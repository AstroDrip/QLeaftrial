# QLeaves recovery reconciliation — 2026-12-07

Primary source: protected 123-product recovery DB, SHA-256 4a3ea32216b68058126c406f7e7ddddd36c17b15890e32c04131d3a1d0f83062. Older 124-product backup is a separate reference, never merged.

Independently derived: 89 named owner plants; 20 reliable source matches; 11 uncertain owner drafts; 58 missing owner drafts. Three recovered garden materials remain direct-root placements. Final plan: 192 products (123 published recovered, 69 unpublished new), 278 unchanged media, 192 zero inventories, 190 single-category links. Owner priority includes 20 reused plants, 69 private drafts and three materials; non-owner recovered records retain false priority. Two source plants with explicitly uncertain identity, Red-Leaf Foliage Plant (QL-025) and Fan-Leaf Plant (QL-038), remain unassigned and available in All Products pending owner review.

Uncertain original products are not renamed or copied into drafts. Remaining recovered records retain exact original name/content; their prior exact-slug category proposals are marked provisional for owner review. Standard Dieffenbachia, Lemon Lime, Corn Plant and Jade records were chosen; their other forms/cultivars remain distinct. Croton Petra/Mammy keep their names. Bougainvillea colour/size SKUs remain separate; the primary pink record retains colour in its description and former-name alias. No invented care, photos or prices. Required draft description is an empty string; optional fields are null.

Original source quantities: {"0":1,"6":1,"7":2,"8":1,"9":4,"10":114}. These are recorded, not treated as real stock. Owner explicitly confirmed zero-stock ordering must be blocked. Source database and original CSVs remain unchanged.

SQL SHA-256: dfe5b3f5f70141d0a9457eb481295bbf9a56632c1ebb5a098d5c7c393e2148e4. Generated INSERT-only transaction validates eleven categories, acquires catalogue locks, refuses nonempty targets, verifies counts/FKs/one-assignment/publication/zero-stock invariants and commits only on success. SQL uses byte-preserving output; the isolated test caught and fixed Windows newline conversion before production execution. Source-derived canonical field fingerprints for every inserted table pass on isolated PostgreSQL, with UTC timestamp handling. Duplicate invocation and category mismatch tests pass.

| Exact owner name | Category | Result | SKU | Evidence / unresolved input |
| --- | --- | --- | --- | --- |
| Monstera | indoor-premium | reused | SP-11345 | Source explicitly identifies Monstera deliciosa; size retained in description/alias |
| Bird of Paradise | indoor-premium | reused | SP-11303 | Source name and description identify Bird of Paradise |
| Dieffenbachia | indoor-premium | reused | QL-058 | Unqualified standard record; bushy/upright/pale-leaf variants preserved separately |
| Epipremnum | indoor-premium | uncertain draft | OWNER-AA5D4A516E725D5E35D7 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: SP-11547 |
| Ficus bonsai S shape | indoor-premium | missing draft | OWNER-23669D8DE17E3271101B | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| Pachira Money Tree | indoor-premium | reused | QL-001 | Source scientificName Pachira aquatica; braided form retained in alias/description |
| Yucca 3 stem | indoor-premium | missing draft | OWNER-E7EF57DE8DCA3FFC5C21 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| Kentia Palm | indoor-premium | uncertain draft | OWNER-4F453DECC4763EBCB652 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: SP-11349 |
| ZZ Bushy Big Pot | indoor-premium | uncertain draft | OWNER-1FA2EA5E3FACE2E53A88 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: SP-11371, SP-11516 |
| Spathyllum | indoor-premium | reused | SP-11333 | Owner explicitly permits Peace Lily match; size retained in alias/description |
| Areca palm | office-plants | reused | SP-11278 | Source name and description identify Areca Palm |
| fiddle fig | office-plants | missing draft | OWNER-501E2DD255C994619574 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| dracaena lemon lime | office-plants | reused | QL-071 | Unqualified Lemon Lime record; cane variants kept separately |
| Dracaena massangena | office-plants | reused | QL-064 | Source scientificName Dracaena fragrans 'Massangeana'; on-canes variant separate |
| ficus Benjamina | office-plants | missing draft | OWNER-A2BE4EC384017CEA1619 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| ficus Benjamina twilight | office-plants | missing draft | OWNER-DD74A73FA734E58AB9C5 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| big kentia palm | office-plants | uncertain draft | OWNER-306B880F5565079019A8 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: SP-11349 |
| aglonima creta | gift-plants | uncertain draft | OWNER-25BF70F53218EFEEC917 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: QL-005, QL-015 |
| aglonima red | gift-plants | reused | SP-11512 | Explicit Aglaonema Red record; Siam Aurora/Pink not substituted |
| Anthurium red | gift-plants | reused | SP-11564 | Explicit red Anthurium; pink record separate |
| Calathea Freddy | gift-plants | reused | QL-026 | Source Freddie, scientificName Goeppertia concinna 'Freddie'; owner spelling retained |
| calathea makoyana | gift-plants | reused | SP-11569 | Explicit Calathea Makoyana record |
| Calathea Orbifolia | gift-plants | reused | QL-033 | Source scientificName Goeppertia orbifolia |
| chamodra palm | gift-plants | uncertain draft | OWNER-052EFC34B36D1DA03466 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: SP-11484, QL-043 |
| marantha | gift-plants | missing draft | OWNER-3672350651915BAB3496 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| monstera adansoni | gift-plants | reused | SP-11518 | Explicit Monstera Adansonii record; owner spelling retained |
| poinsettia | gift-plants | missing draft | OWNER-0B040D5B36C63F0228B4 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| pothos | hanging-plants-succulents | uncertain draft | OWNER-1063AA19C81CCD227EC0 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: SP-11547 |
| nephrocephis hanging | hanging-plants-succulents | uncertain draft | OWNER-014818E1AD9F9C391C1B | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: SP-11522 |
| lipstick plant | hanging-plants-succulents | missing draft | OWNER-F214395D7F62E4656CC5 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| Scindapus hanging | hanging-plants-succulents | missing draft | OWNER-3A29CD94BA2937E0F973 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| Traescantia | hanging-plants-succulents | missing draft | OWNER-9E89588E5A7700CD21FA | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| cactus | hanging-plants-succulents | uncertain draft | OWNER-C49A52913DA41EB2A15E | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: SP-11874, QL-050 |
| crassula | hanging-plants-succulents | reused | QL-051 | Unqualified Jade Plant with Crassula ovata; Gollum cultivar separate |
| howaritha | hanging-plants-succulents | missing draft | OWNER-06857BF5A944A9C4AEEC | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| bamboo sticks | hanging-plants-succulents | missing draft | OWNER-5B5D2B3C5039CB09B108 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| croton plant | hanging-plants-succulents | reused | QL-045 | Source Codiaeum variegatum, narrow-red-leaf form in alias/description; Petra/Mammy names preserved |
| Bougainvillea | outdoor-flowering-plants | reused | SP-11637 | Existing pink Bougainvillea; pink identity remains in description/alias; all colour/size SKUs retained |
| Adenium | outdoor-flowering-plants | reused | SP-11645 | Explicit Adenium record |
| Allamanda | outdoor-flowering-plants | reused | SP-11647 | Source Alamanda description identifies golden trumpet plant; owner spelling retained |
| Jatropha | outdoor-flowering-plants | missing draft | OWNER-CC7E86DF5F7658C3E89B | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| Begonia radicans | outdoor-flowering-plants | missing draft | OWNER-5B066707E710D590AAF2 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| blue bell | outdoor-flowering-plants | missing draft | OWNER-71A8F8ADD25D48D40B96 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| big Bougainvillea | outdoor-flowering-plants | uncertain draft | OWNER-D6664182133DA292E70C | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: HB-DRAFT-7 |
| cassia alata | outdoor-flowering-plants | missing draft | OWNER-A9CED8FBFFC643EC3FCD | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| cassia fistula | outdoor-flowering-plants | missing draft | OWNER-DE60D95A6B0B7225587B | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| millingtonia hortensis | outdoor-flowering-plants | missing draft | OWNER-8669485C5B5466C8ED7F | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| Murayya jasmine | jasmine-varieties-climbers | missing draft | OWNER-86508E062A3EDBEC5174 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| jasmine grandiflora | jasmine-varieties-climbers | missing draft | OWNER-D1C6D66CD9A7619C618D | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| jasmine sambac | jasmine-varieties-climbers | missing draft | OWNER-FA80904860BBCA852314 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| jasmine mogra | jasmine-varieties-climbers | missing draft | OWNER-EED53F492396A5EE5DE1 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| jasmine nithidum | jasmine-varieties-climbers | missing draft | OWNER-412F34B5A6227D5A6728 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| Quiscalis India (Rangoon creeper) | jasmine-varieties-climbers | missing draft | OWNER-5F4FA906564BEFA8DC76 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| night blooming jasmine | jasmine-varieties-climbers | missing draft | OWNER-3E982AF7FDF4047A12EF | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| brufelsia | jasmine-varieties-climbers | missing draft | OWNER-A8471AEA0B3CF72BF6F7 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| roses | jasmine-varieties-climbers | missing draft | OWNER-C90A4D8BB807941A9CD0 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| gardeniya | jasmine-varieties-climbers | missing draft | OWNER-07638EB27997E2C37ADB | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| Mandevilla | jasmine-varieties-climbers | missing draft | OWNER-F40D12D9F8C753DC714C | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| coral vine | jasmine-varieties-climbers | missing draft | OWNER-88DD5937537573DE38EC | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| Duranta | jasmine-varieties-climbers | missing draft | OWNER-92940E7C05D6778272C3 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| ipomea | jasmine-varieties-climbers | missing draft | OWNER-449D9448E990C1EE85D3 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| jacqomontia | jasmine-varieties-climbers | missing draft | OWNER-B9D47E42BED15A03B961 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| cassia | jasmine-varieties-climbers | missing draft | OWNER-583495991B1CB7003B87 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| big olive tree | trees | missing draft | OWNER-E702A92026ACE8A244AC | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| kinar sidra tree | trees | missing draft | OWNER-493D8408B2076E77BA15 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| albizia lebbeck | trees | missing draft | OWNER-BE8796055749ACD7F2FA | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| neem tree | trees | missing draft | OWNER-1F32DC0DC439BED34CD9 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| ravenata madagascariensis | trees | missing draft | OWNER-0F984F47C49C57230F0E | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| bucida | trees | missing draft | OWNER-32F841F489B2E502B396 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| sesbania grandiflora | trees | missing draft | OWNER-8F6345F556264EEE7D8A | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| Tecomaria capensis yellow | trees | missing draft | OWNER-BD4432003AB97A745431 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| pennijetum setaceum | trees | missing draft | OWNER-5287DBD9BBA892C66FF1 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| ehretta ball | trees | missing draft | OWNER-076039E20604C684A753 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| ehretta cone shape | trees | missing draft | OWNER-41E817D8024D88CC12EA | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| hibiscus | trees | missing draft | OWNER-9D49CF3FDE30B347D962 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| leucophyllum frutescens | trees | missing draft | OWNER-9935946A1545D88DC4F9 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| Alovera | fruits-herbs | reused | SP-11643 | Explicit Aloe Vera record; owner spelling retained |
| basil | fruits-herbs | missing draft | OWNER-8769CEA7D3516228B737 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| mint | fruits-herbs | missing draft | OWNER-354132681D4F01D90AA8 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| holy tulsi | fruits-herbs | missing draft | OWNER-B5A53C3CCE9221DC1767 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| morigha | fruits-herbs | missing draft | OWNER-BD48ED60F82AC928AE5F | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| banana plant | fruits-herbs | missing draft | OWNER-E8768542E8C57C91168F | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| citrus kumquat | fruits-herbs | missing draft | OWNER-CD844AC5C7AE1BC55C77 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| mulberry red | fruits-herbs | missing draft | OWNER-E563035519AAF6669A66 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| sapota | fruits-herbs | missing draft | OWNER-47366CF087C60DE48746 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| punica grantum | fruits-herbs | missing draft | OWNER-82855D08C7583348E266 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| grapevine | fruits-herbs | uncertain draft | OWNER-C42BC244D1DE6C173E77 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: QL-044 |
| passion fruit | fruits-herbs | missing draft | OWNER-028FB6B3F5A9E454F873 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |
| mango tree | fruits-herbs | missing draft | OWNER-3D6F5B1BBF9DAABFC3A3 | Owner draft: identity/content/price/availability/photos require confirmation. Candidates: no reliable recovered match |

Missing drafts need owner-approved identity, description, images, price/cost and physical availability before publication. Uncertain candidates need form/variety confirmation; Grape Ivy is not Grapevine, generic Succulent/Pencil Plant is not confirmed Cactus, Boston Fern is not confirmed hanging Nephrolepis. No draft is orderable.
