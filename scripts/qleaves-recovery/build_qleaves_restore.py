"""Generate a guarded catalogue-only PostgreSQL restore. Never connects to production."""
import argparse
import collections
import csv
import datetime as dt
import hashlib
import json
import pathlib
import re
import shutil
import sqlite3

ROOT = pathlib.Path(__file__).resolve().parents[2]
HERE = pathlib.Path(__file__).resolve().parent
SOURCE_SHA = "4a3ea32216b68058126c406f7e7ddddd36c17b15890e32c04131d3a1d0f83062"
# Reviewed against source descriptions/scientificName and the explicit owner instructions.
# One primary record per owner name; other sizes/cultivars remain separate unchanged records.
MATCHES = {
    "Monstera": ("SP-11345", "Source explicitly identifies Monstera deliciosa; size retained in description/alias"),
    "Bird of Paradise": ("SP-11303", "Source name and description identify Bird of Paradise"),
    "Dieffenbachia": ("QL-058", "Unqualified standard record; bushy/upright/pale-leaf variants preserved separately"),
    "Pachira Money Tree": ("QL-001", "Source scientificName Pachira aquatica; braided form retained in alias/description"),
    "Spathyllum": ("SP-11333", "Owner explicitly permits Peace Lily match; size retained in alias/description"),
    "Areca palm": ("SP-11278", "Source name and description identify Areca Palm"),
    "dracaena lemon lime": ("QL-071", "Unqualified Lemon Lime record; cane variants kept separately"),
    "Dracaena massangena": ("QL-064", "Source scientificName Dracaena fragrans 'Massangeana'; on-canes variant separate"),
    "aglonima red": ("SP-11512", "Explicit Aglaonema Red record; Siam Aurora/Pink not substituted"),
    "Anthurium red": ("SP-11564", "Explicit red Anthurium; pink record separate"),
    "Calathea Freddy": ("QL-026", "Source Freddie, scientificName Goeppertia concinna 'Freddie'; owner spelling retained"),
    "calathea makoyana": ("SP-11569", "Explicit Calathea Makoyana record"),
    "Calathea Orbifolia": ("QL-033", "Source scientificName Goeppertia orbifolia"),
    "monstera adansoni": ("SP-11518", "Explicit Monstera Adansonii record; owner spelling retained"),
    "crassula": ("QL-051", "Unqualified Jade Plant with Crassula ovata; Gollum cultivar separate"),
    "croton plant": ("QL-045", "Source Codiaeum variegatum, narrow-red-leaf form in alias/description; Petra/Mammy names preserved"),
    "Bougainvillea": ("SP-11637", "Existing pink Bougainvillea; pink identity remains in description/alias; all colour/size SKUs retained"),
    "Adenium": ("SP-11645", "Explicit Adenium record"),
    "Allamanda": ("SP-11647", "Source Alamanda description identifies golden trumpet plant; owner spelling retained"),
    "Alovera": ("SP-11643", "Explicit Aloe Vera record; owner spelling retained"),
}
UNCERTAIN = {
    "Epipremnum": ["SP-11547"], "pothos": ["SP-11547"],
    "Kentia Palm": ["SP-11349"], "big kentia palm": ["SP-11349"],
    "ZZ Bushy Big Pot": ["SP-11371", "SP-11516"],
    "aglonima creta": ["QL-005", "QL-015"], "chamodra palm": ["SP-11484", "QL-043"],
    "nephrocephis hanging": ["SP-11522"], "cactus": ["SP-11874", "QL-050"],
    "big Bougainvillea": ["HB-DRAFT-7"], "grapevine": ["QL-044"],
}
CATEGORY_IDS = {
    "indoor": "cat_indoor_plants", "outdoor": "cat_outdoor_plants", "garden-materials": "cat_garden_tools_materials",
    "indoor-premium": "cat_indoor_premium", "office-plants": "cat_office_plants", "gift-plants": "cat_gift_plants",
    "hanging-plants-succulents": "cat_hanging_plants_succulents", "outdoor-flowering-plants": "cat_outdoor_flowering",
    "jasmine-varieties-climbers": "cat_jasmine_climbers", "trees": "cat_trees", "fruits-herbs": "cat_fruits_herbs",
}

def quoted(value):
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, int):
        return str(value)
    if not isinstance(value, str) or "\x00" in value:
        raise ValueError("Unsupported SQL value")
    return "'" + value.replace("'", "''") + "'"

def timestamp(value):
    if isinstance(value, (int, float)):
        return dt.datetime.fromtimestamp(value / 1000, dt.timezone.utc).isoformat(timespec="milliseconds")
    return value

def insert(table, rows):
    if not rows:
        return ""
    columns = list(rows[0])
    if any(list(row) != columns for row in rows):
        raise ValueError("Inconsistent insert columns")
    return 'INSERT INTO public."' + table + '" (' + ','.join('"'+c+'"' for c in columns) + ') VALUES\n' + ',\n'.join('('+','.join(quoted(row[c]) for c in columns)+')' for row in rows) + ';\n'

def build(source, schema_file, output):
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    if digest != SOURCE_SHA:
        raise ValueError("Recovery source fingerprint changed; independently review before continuing")
    work = ROOT / "test-results/recovery/working"
    work.mkdir(parents=True, exist_ok=True)
    copy = work / (digest + ".db")
    if not copy.exists():
        shutil.copyfile(source, copy)
    if hashlib.sha256(copy.read_bytes()).hexdigest() != digest:
        raise ValueError("Working copy differs")
    db = sqlite3.connect(copy.as_uri() + "?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    try:
        if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("SQLite integrity failed")
        tables = {t: [dict(r) for r in db.execute('SELECT * FROM "'+t+'" ORDER BY '+('productId' if t == 'Inventory' else 'id'))] for t in ["Product", "ProductMedia", "Inventory"]}
    finally:
        db.close()
    if [len(tables[t]) for t in tables] != [123, 278, 123]:
        raise ValueError("Unexpected recovery counts")
    owners = json.loads((HERE / "owner-catalogue.json").read_text(encoding="utf-8"))
    if len(owners) != 89 or len({o['name'] for o in owners}) != len(owners):
        raise ValueError("Owner list differs")
    live = json.loads(schema_file.read_text(encoding="utf-8"))
    columns = collections.defaultdict(dict)
    for c in live["columns"]:
        columns[c["table_name"]][c["column_name"]] = c
    products = tables["Product"]
    by_sku = {p["sku"]: p for p in products}
    originals = {p["id"]: dict(p) for p in products}
    if {i['productId'] for i in tables['Inventory']} != set(originals):
        raise ValueError('Source inventory foreign keys differ')
    with (ROOT / "apps/api/data/catalogue/category-placement-plan.csv").open(encoding="utf-8-sig", newline="") as f:
        previous = {r["slug"]: r for r in csv.DictReader(f)}
    categories = {c["slug"]: c for c in live["categories"]}
    expected_categories = []
    for slug, category_id in CATEGORY_IDS.items():
        root = next((o['root'] for o in owners if o['category'] == slug), None)
        parent = CATEGORY_IDS['indoor' if root == 'Indoor Plants' else 'outdoor'] if root else None
        name = {"indoor": "Indoor Plants", "outdoor": "Outdoor Plants", "garden-materials": "Garden Tools and Materials"}.get(slug)
        if name is None:
            name = {"indoor-premium":"Indoor Premium","office-plants":"Office Plants","gift-plants":"Gift Plants","hanging-plants-succulents":"Hanging Plants and Succulents","outdoor-flowering-plants":"Outdoor Flowering Plants","jasmine-varieties-climbers":"Jasmine Varieties and Climbers","trees":"Trees","fruits-herbs":"Fruits and Herbs"}[slug]
        expected = dict(id=category_id, slug=slug, name=name, parentId=parent)
        if categories.get(slug) != expected:
            raise ValueError("Live category differs: " + slug)
        expected_categories.append(expected)
    links = {}
    unresolved = []
    for p in products:
        # Their source notes explicitly say identity is unconfirmed; neither has
        # enough evidence to choose an owner leaf category. Keep visible in All Products.
        if p['sku'] in ['QL-025', 'QL-038']:
            unresolved.append(p['sku']); continue
        old = previous.get(p['slug'])
        if not old:
            unresolved.append(p['sku']); continue
        slug = next((s for s, c in categories.items() if c['name'] == old['subcategory']), None)
        if old['subcategory'] == 'Garden Materials': slug = 'garden-materials'
        if not slug:
            unresolved.append(p['sku']); continue
        links[p['id']] = dict(productId=p['id'], categoryId=CATEGORY_IDS[slug], ownerPriority=False, sortOrder=int(old['sortOrder']), reviewRequired=True, reviewNote='Provisional prior exact-slug category placement; not a confirmed owner-name match. ' + old['mappingNote'])
    reconciliation = []
    used = set()
    for owner in owners:
        name = owner['name']; match = MATCHES.get(name)
        if match:
            sku, evidence = match
            if sku in used or sku not in by_sku:
                raise ValueError("Repeated or missing reliable source SKU")
            used.add(sku); p = by_sku[sku]
            former = p['name']; aliases = p.get('searchAliases') or ''
            if former != name:
                p['searchAliases'] = '\n'.join(x for x in [aliases, former] if x)
            p['name'] = name
            result = 'reused'
        else:
            token = hashlib.sha256((owner['category']+'|'+name).encode()).hexdigest()[:20]
            p = dict(id='owner_'+token, slug='owner-'+re.sub('[^a-z0-9]+','-',name.lower()).strip('-')+'-'+token[:6], sku='OWNER-'+token.upper(), name=name, description='', category=owner['root'], priceQar=0, costPrice=0, published=False, featured=False, needsReview=True, reviewNote='Owner draft: identity/content/price/availability/photos require confirmation. Candidates: '+(', '.join(UNCERTAIN.get(name, [])) or 'no reliable recovered match'), createdAt='2026-12-07T00:00:00.000+00:00', updatedAt='2026-12-07T00:00:00.000+00:00')
            # Keep inserts uniform without inventing optional product content.
            for key in products[0]:
                p.setdefault(key, None)
            p = {key:p[key] for key in products[0]}
            products.append(p)
            evidence = p['reviewNote']; result = 'uncertain draft' if name in UNCERTAIN else 'missing draft'
        links[p['id']] = dict(productId=p['id'], categoryId=CATEGORY_IDS[owner['category']], ownerPriority=True, sortOrder=owner['sortOrder'], reviewRequired=not bool(match), reviewNote=evidence)
        reconciliation.append(dict(owner=name, category=owner['category'], productId=p['id'], sku=p['sku'], result=result, evidence=evidence))
    for rank, sku in enumerate(['SP-11887','SP-11897','SP-11877'],1):
        p=by_sku[sku]; links[p['id']]=dict(productId=p['id'],categoryId=CATEGORY_IDS['garden-materials'],ownerPriority=True,sortOrder=rank,reviewRequired=False,reviewNote='Owner explicitly placed recovered garden material directly under root')
    for field in ['id','sku','slug']:
        if len({p[field] for p in products}) != len(products):
            raise ValueError('Collision: '+field)
    for p in products:
        if p['id'] in originals:
            for key,value in originals[p['id']].items():
                if key not in ['name','searchAliases'] and p[key] != value: raise ValueError('Recovered field changed: '+key)
    for m in tables['ProductMedia']:
        if m['productId'] not in originals or not (ROOT/'apps/web/public'/m['url'].lstrip('/')).is_file():
            raise ValueError('Missing media target or file')
    old_inventory = {i['productId']:i for i in tables['Inventory']}
    tables['Inventory'] = [dict(productId=p['id'],quantity=0,createdAt=old_inventory.get(p['id'],p)['createdAt'],updatedAt=old_inventory.get(p['id'],p)['updatedAt']) for p in products]
    tables['ProductCategory'] = list(links.values())
    for table, records in tables.items():
        for row in records:
            for key in list(row):
                c=columns[table].get(key)
                if not c: raise ValueError('Column absent in PostgreSQL: '+table+'.'+key)
                if row[key] is not None and c['data_type']=='boolean':row[key]=bool(row[key])
                if row[key] is not None and c['data_type'].startswith('timestamp'):row[key]=timestamp(row[key])
            for key,c in columns[table].items():
                if c['is_nullable']=='NO' and c['column_default'] is None and row.get(key) is None:
                    raise ValueError('Required value missing: '+table+'.'+key)
    sql=['-- Catalogue-only restoration. Generated from protected source SHA256 '+digest, 'BEGIN;', "SET LOCAL lock_timeout = '10s';", "SET LOCAL statement_timeout = '120s';", 'SET LOCAL standard_conforming_strings = on;', 'LOCK TABLE public."Product",public."ProductMedia",public."Inventory",public."ProductCategory",public."Category" IN EXCLUSIVE MODE;', 'DO $gate$ BEGIN']
    for table in tables:
        sql.append('IF EXISTS (SELECT 1 FROM public."'+table+'") THEN RAISE EXCEPTION \'Catalogue table not empty: '+table+'\'; END IF;')
    sql.append('IF (SELECT count(*) FROM public."Category") <> 11 THEN RAISE EXCEPTION \'Unexpected categories\'; END IF;')
    for c in expected_categories:
        where=' AND '.join('"'+k+'" IS NOT DISTINCT FROM '+quoted(v) for k,v in c.items())
        sql.append('IF NOT EXISTS (SELECT 1 FROM public."Category" WHERE '+where+') THEN RAISE EXCEPTION \'Category mismatch: '+c['slug']+'\'; END IF;')
    sql.append('END $gate$;')
    for table in ['Product','ProductMedia','Inventory','ProductCategory']:sql.append(insert(table,tables[table]))
    sql.append('DO $verify$ BEGIN')
    for table, records in tables.items():
        sql.append('IF (SELECT count(*) FROM public."'+table+'") <> '+str(len(records))+" THEN RAISE EXCEPTION 'Count mismatch: "+table+"'; END IF;")
    sql += ["IF EXISTS (SELECT 1 FROM public.\"Inventory\" WHERE quantity <> 0) THEN RAISE EXCEPTION 'Inventory not zero'; END IF;", "IF (SELECT count(*) FROM public.\"Product\" WHERE published) <> 123 THEN RAISE EXCEPTION 'Publication mismatch'; END IF;"]
    for table in ['ProductMedia','Inventory','ProductCategory']:
        sql.append('IF EXISTS (SELECT 1 FROM public."'+table+'" a LEFT JOIN public."Product" p ON p.id=a."productId" WHERE p.id IS NULL) THEN RAISE EXCEPTION \'Orphan '+table+'\'; END IF;')
    sql += ['IF EXISTS (SELECT 1 FROM public."ProductCategory" GROUP BY "productId" HAVING count(*) <> 1) THEN RAISE EXCEPTION \'Duplicate category assignment\'; END IF;', 'END $verify$;', 'COMMIT;']
    # Text-mode Windows newline conversion would alter newlines INSIDE descriptions.
    output.write_bytes(('\n'.join(sql)+'\n').encode('utf-8'))
    fingerprints={}
    for table, records in tables.items():
        normalized=[{k:(v.replace('+00:00','Z') if k in ['createdAt','updatedAt'] else v) for k,v in row.items()} for row in records]
        normalized.sort(key=lambda r:r['productId'] if table in ['Inventory','ProductCategory'] else r['id'])
        fingerprints[table]=dict(columns=list(records[0]),sha256=hashlib.sha256(json.dumps(normalized,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest())
        (work/(table+'-expected.json')).write_text(json.dumps(normalized,ensure_ascii=False),encoding='utf-8')
    report=dict(sourceSha256=digest,sqlSha256=hashlib.sha256(output.read_bytes()).hexdigest(),counts={t:len(r) for t,r in tables.items()},fingerprints=fingerprints,categories=expected_categories,ownerResults=dict(collections.Counter(r['result'] for r in reconciliation)),unassignedRecoveredSkus=unresolved,originalInventoryQuantities=dict(collections.Counter(i['quantity'] for i in old_inventory.values())),reconciliation=reconciliation)
    (HERE/'restore-manifest.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    if hashlib.sha256(source.read_bytes()).hexdigest()!=digest:raise ValueError('Protected source changed')
    return report

if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--source',type=pathlib.Path,default=ROOT/'qleaves-recovery-20261207.db')
    parser.add_argument('--schema',type=pathlib.Path,default=ROOT/'test-results/recovery/production-preflight.json')
    parser.add_argument('--output',type=pathlib.Path,default=HERE/'qleaves-production-restore.sql')
    args=parser.parse_args()
    result=build(args.source,args.schema,args.output)
    print(json.dumps({k:v for k,v in result.items() if k!='reconciliation'}))
