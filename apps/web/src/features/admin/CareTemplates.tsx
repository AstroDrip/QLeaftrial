import { useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyError } from "../../lib/friendly-error";
import { adminApi, type CareTemplate, type CareTemplateInput } from "./admin-api";

export const CARE_KEYS = ["light", "lightAr", "watering", "wateringAr", "humidity", "humidityAr", "soil", "soilAr", "temperature", "temperatureAr", "careLevel", "handlingNote", "handlingNoteAr"] as const;
export type CareKey = typeof CARE_KEYS[number];
export type CareValues = Partial<Record<CareKey, string>>;

const MAX_LENGTH: Record<Exclude<CareKey, "careLevel">, number> = { light: 160, lightAr: 160, watering: 250, wateringAr: 250, humidity: 200, humidityAr: 200, soil: 200, soilAr: 200, temperature: 200, temperatureAr: 200, handlingNote: 300, handlingNoteAr: 300 };
const LEVELS = ["easy", "moderate", "demanding"] as const;

export function careFieldLabel(key: CareKey, isArabic: boolean): string {
  const base = key.replace(/Ar$/, "") as "light" | "watering" | "humidity" | "soil" | "temperature" | "careLevel" | "handlingNote";
  const names = isArabic
    ? { light: "الإضاءة", watering: "الري", humidity: "الرطوبة", soil: "التربة", temperature: "درجة الحرارة", careLevel: "مستوى العناية", handlingNote: "ملاحظة التعامل" }
    : { light: "Light", watering: "Watering", humidity: "Humidity", soil: "Soil", temperature: "Temperature", careLevel: "Care level", handlingNote: "Handling note" };
  if (key === "careLevel") return names.careLevel;
  return `${names[base]} (${key.endsWith("Ar") ? (isArabic ? "بالعربية" : "Arabic") : (isArabic ? "بالإنجليزية" : "English")})`;
}

/** Only what the template actually says: a blank template field never erases what is already typed. */
export function templateValues(template: CareTemplate): CareValues {
  return Object.fromEntries(CARE_KEYS.flatMap((key) => template[key] ? [[key, template[key] as string]] : []));
}

// These fields sit inside product forms, where Enter would otherwise save the product.
const holdEnter = (event: KeyboardEvent) => { if (event.key === "Enter") event.preventDefault(); };

export function CareTemplateBar({ values, onApply, isArabic }: { values: CareValues; onApply: (patch: CareValues) => void; isArabic: boolean }) {
  const queryClient = useQueryClient();
  const templates = useQuery({ queryKey: ["admin", "care-templates"], queryFn: adminApi.careTemplates });
  const [selectedId, setSelectedId] = useState("");
  const [applied, setApplied] = useState<{ name: string; values: CareValues } | null>(null);
  const [editor, setEditor] = useState<{ id: string | null; name: string; values: CareValues } | null>(null);
  const [message, setMessage] = useState("");
  const items = templates.data?.items ?? [];
  const selected = items.find((item) => item.id === selectedId);
  const t = isArabic
    ? { title: "قوالب العناية", choose: "اختر قالبًا", apply: "تطبيق القالب", create: "قالب جديد", fromCurrent: "حفظ القيم الحالية كقالب", edit: "تعديل القالب", remove: "حذف القالب", confirmRemove: "حذف هذا القالب؟ لن تتغير المنتجات.", name: "اسم القالب", save: "حفظ القالب", saving: "جارٍ الحفظ…", cancel: "إلغاء", saved: "تم حفظ القالب", removed: "تم حذف القالب", will: "سيتم نسخ:", applied: (name: string) => `تم نسخ «${name}». راجع القيم ثم احفظ المنتج.`, edited: "تم تعديلها بعد النسخ:", loadError: "تعذر تحميل القوالب.", none: "غير محدد", levels: { easy: "سهل", moderate: "متوسط", demanding: "يحتاج عناية" } }
    : { title: "Care templates", choose: "Choose a template", apply: "Apply template", create: "New template", fromCurrent: "Save current values as template", edit: "Edit template", remove: "Delete template", confirmRemove: "Delete this template? Products will not change.", name: "Template name", save: "Save template", saving: "Saving…", cancel: "Cancel", saved: "Template saved", removed: "Template deleted", will: "This will copy:", applied: (name: string) => `Copied “${name}”. Review the values, then save the product.`, edited: "Edited since copying:", loadError: "Could not load templates.", none: "Not set", levels: { easy: "Easy", moderate: "Moderate", demanding: "Needs attention" } };

  const done = (text: string) => { setMessage(text); return queryClient.invalidateQueries({ queryKey: ["admin", "care-templates"] }); };
  const failed = (error: unknown) => setMessage(friendlyError(error, isArabic ? "ar" : "en"));
  const save = useMutation({
    mutationFn: ({ id, input }: { id: string | null; input: CareTemplateInput }) => id ? adminApi.updateCareTemplate(id, input) : adminApi.createCareTemplate(input),
    onSuccess: (template) => { setEditor(null); setSelectedId(template.id); return done(t.saved); },
    onError: failed,
  });
  const remove = useMutation({ mutationFn: (id: string) => adminApi.deleteCareTemplate(id), onSuccess: () => { setSelectedId(""); return done(t.removed); }, onError: failed });

  const current = Object.fromEntries(CARE_KEYS.flatMap((key) => values[key]?.trim() ? [[key, values[key]!.trim()]] : [])) as CareValues;
  const changed = applied ? (Object.keys(applied.values) as CareKey[]).filter((key) => (values[key] ?? "") !== applied.values[key]) : [];
  const change = (key: CareKey, value: string) => setEditor((draft) => draft && { ...draft, values: { ...draft.values, [key]: value } });

  function saveEditor() {
    if (!editor || save.isPending) return;
    setMessage("");
    const fields = Object.fromEntries(CARE_KEYS.map((key) => [key, editor.values[key]?.trim() || null]));
    save.mutate({ id: editor.id, input: { name: editor.name.trim(), ...fields } as CareTemplateInput });
  }

  return (
    <fieldset className="admin-care-templates" data-testid="care-templates">
      <legend>{t.title}</legend>
      <div className="admin-care-templates__row">
        <select aria-label={t.choose} value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setMessage(""); }}>
          <option value="">{t.choose}</option>
          {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <button type="button" disabled={!selected} onClick={() => { if (!selected) return; const patch = templateValues(selected); onApply(patch); setApplied({ name: selected.name, values: patch }); setMessage(""); }}>{t.apply}</button>
        <button type="button" onClick={() => setEditor({ id: null, name: "", values: {} })}>{t.create}</button>
        <button type="button" disabled={!Object.keys(current).length} onClick={() => setEditor({ id: null, name: "", values: current })}>{t.fromCurrent}</button>
        <button type="button" disabled={!selected} onClick={() => selected && setEditor({ id: selected.id, name: selected.name, values: templateValues(selected) })}>{t.edit}</button>
        <button type="button" disabled={!selected || remove.isPending} onClick={() => { if (selected && window.confirm(t.confirmRemove)) remove.mutate(selected.id); }}>{t.remove}</button>
      </div>
      {templates.isError ? <p role="status">{t.loadError}</p> : null}
      {selected && !editor ? (
        <div className="admin-care-templates__preview">
          <p>{t.will}</p>
          <ul>{(Object.entries(templateValues(selected)) as Array<[CareKey, string]>).map(([key, value]) => <li key={key}><strong>{careFieldLabel(key, isArabic)}:</strong> <bdi>{key === "careLevel" ? t.levels[value as typeof LEVELS[number]] ?? value : value}</bdi></li>)}</ul>
        </div>
      ) : null}
      {applied ? <p role="status">{t.applied(applied.name)}{changed.length ? ` ${t.edited} ${changed.map((key) => careFieldLabel(key, isArabic)).join(", ")}` : ""}</p> : null}
      {editor ? (
        <div className="admin-care-templates__editor" onKeyDown={holdEnter}>
          <label>{t.name}<input maxLength={80} value={editor.name} onChange={(event) => setEditor({ ...editor, name: event.target.value })} /></label>
          {CARE_KEYS.map((key) => key === "careLevel" ? (
            <label key={key}>{`${t.title}: ${careFieldLabel(key, isArabic)}`}<select value={editor.values[key] ?? ""} onChange={(event) => change(key, event.target.value)}><option value="">{t.none}</option>{LEVELS.map((level) => <option key={level} value={level}>{t.levels[level]}</option>)}</select></label>
          ) : (
            <label key={key}>{`${t.title}: ${careFieldLabel(key, isArabic)}`}<input dir={key.endsWith("Ar") ? "rtl" : "ltr"} maxLength={MAX_LENGTH[key]} value={editor.values[key] ?? ""} onChange={(event) => change(key, event.target.value)} /></label>
          ))}
          <div className="admin-care-templates__row">
            <button type="button" disabled={save.isPending || editor.name.trim().length < 2} onClick={saveEditor}>{save.isPending ? t.saving : t.save}</button>
            <button type="button" onClick={() => { setEditor(null); setMessage(""); }}>{t.cancel}</button>
          </div>
        </div>
      ) : null}
      <p aria-live="polite">{message}</p>
    </fieldset>
  );
}
