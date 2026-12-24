import { useEffect, useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyError } from "../../lib/friendly-error";
import { adminApi, type CareTemplate, type CareTemplateInput } from "./admin-api";

export const CARE_KEYS = ["light", "lightAr", "watering", "wateringAr", "humidity", "humidityAr", "soil", "soilAr", "temperature", "temperatureAr", "careLevel", "handlingNote", "handlingNoteAr"] as const;
export type CareKey = typeof CARE_KEYS[number];
export type CareValues = Partial<Record<CareKey, string>>;

const MAX_LENGTH: Record<Exclude<CareKey, "careLevel">, number> = { light: 160, lightAr: 160, watering: 250, wateringAr: 250, humidity: 200, humidityAr: 200, soil: 200, soilAr: 200, temperature: 200, temperatureAr: 200, handlingNote: 300, handlingNoteAr: 300 };
const LEVELS = ["easy", "moderate", "demanding"] as const;
const ICONS = {
  plus: "M12 5v14M5 12h14",
  edit: "M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4ZM13.5 6.500l4 4",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
};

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

export function CareTemplateBar({ values, onApply, isArabic, language, onEditingChange }: { values: CareValues; onApply: (patch: CareValues) => void; isArabic: boolean; language?: "en" | "ar"; onEditingChange?: (editing: boolean) => void }) {
  const queryClient = useQueryClient();
  const templates = useQuery({ queryKey: ["admin", "care-templates"], queryFn: adminApi.careTemplates });
  const [selectedId, setSelectedId] = useState("");
  const [applied, setApplied] = useState<{ name: string; values: CareValues } | null>(null);
  const [editor, setEditor] = useState<{ id: string | null; name: string; values: CareValues } | null>(null);
  const [message, setMessage] = useState("");
  // The template is filled in one language at a time; switching keeps both.
  const [editorLanguage, setEditorLanguage] = useState<"en" | "ar">(language ?? (isArabic ? "ar" : "en"));
  const editing = Boolean(editor);
  // The form opens in whichever language the product editor is showing.
  useEffect(() => { if (!editing) setEditorLanguage(language ?? (isArabic ? "ar" : "en")); }, [editing, language, isArabic]);
  useEffect(() => { onEditingChange?.(editing); }, [editing, onEditingChange]);
  const items = templates.data?.items ?? [];
  const selected = items.find((item) => item.id === selectedId);
  const t = isArabic
    ? { title: "قوالب العناية", choose: "اختر قالبًا", apply: "تطبيق القالب", create: "قالب جديد", edit: "تعديل القالب", remove: "حذف القالب", confirmRemove: "حذف هذا القالب؟ لن تتغير المنتجات.", name: "اسم القالب", save: "حفظ القالب", saving: "جارٍ الحفظ…", cancel: "إلغاء", saved: "تم حفظ القالب", removed: "تم حذف القالب", will: "سيتم نسخ:", applied: (name: string) => `تم نسخ «${name}». راجع القيم ثم احفظ المنتج.`, edited: "تم تعديلها بعد النسخ:", loadError: "تعذر تحميل القوالب.", filled: "تمت تعبئته بقيم هذه النبتة.", blank: "ابدأ فارغًا", none: "غير محدد", levels: { easy: "سهل", moderate: "متوسط", demanding: "يحتاج عناية" } }
    : { title: "Care templates", choose: "Choose a template", apply: "Apply template", create: "New template", edit: "Edit template", remove: "Delete template", confirmRemove: "Delete this template? Products will not change.", name: "Template name", save: "Save template", saving: "Saving…", cancel: "Cancel", saved: "Template saved", removed: "Template deleted", will: "This will copy:", applied: (name: string) => `Copied “${name}”. Review the values, then save the product.`, edited: "Edited since copying:", loadError: "Could not load templates.", filled: "Filled in with this plant’s values.", blank: "Start blank", none: "Not set", levels: { easy: "Easy", moderate: "Moderate", demanding: "Needs attention" } };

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

  const copied = selected ? Object.entries(templateValues(selected)) as Array<[CareKey, string]> : [];
  const short = isArabic
    ? { apply: "تطبيق", create: "جديد", edit: "تعديل", remove: "حذف", preview: (n: number) => `ما الذي سيُنسخ (${n})` }
    : { apply: "Apply", create: "New", edit: "Edit", remove: "Delete", preview: (n: number) => `What it copies (${n})` };

  // Short words on the buttons; the full action stays as each button's name.
  const action = (icon: keyof typeof ICONS, text: string, name: string, disabled: boolean, onClick: () => void, danger = false) => (
    <button type="button" className={`admin-care-templates__action${danger ? " admin-care-templates__action--danger" : ""}`} aria-label={name} title={name} disabled={disabled} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={ICONS[icon]} /></svg>
      <span>{text}</span>
    </button>
  );

  return (
    <div className="admin-care-templates" role="group" aria-label={t.title} data-testid="care-templates">
      <p className="admin-care-templates__title">{t.title}</p>
      <div className="admin-care-templates__picker">
        <select aria-label={t.choose} value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setMessage(""); }}>
          <option value="">{t.choose}</option>
          {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <button type="button" className="admin-care-templates__primary" aria-label={t.apply} disabled={!selected} onClick={() => { if (!selected) return; const patch = templateValues(selected); onApply(patch); setApplied({ name: selected.name, values: patch }); setMessage(""); }}>{short.apply}</button>
      </div>
      <div className="admin-care-templates__actions">
        {action("plus", short.create, t.create, false, () => setEditor({ id: null, name: "", values: current }))}
        {action("edit", short.edit, t.edit, !selected, () => { if (selected) setEditor({ id: selected.id, name: selected.name, values: templateValues(selected) }); })}
        {action("trash", short.remove, t.remove, !selected || remove.isPending, () => { if (selected && window.confirm(t.confirmRemove)) remove.mutate(selected.id); }, true)}
      </div>
      {templates.isError ? <p role="status">{t.loadError}</p> : null}
      {selected && !editor ? (
        <details className="admin-care-templates__preview">
          <summary>{short.preview(copied.length)}</summary>
          <dl>{copied.map(([key, value]) => <div key={key}><dt>{careFieldLabel(key, isArabic)}</dt><dd><bdi>{key === "careLevel" ? t.levels[value as typeof LEVELS[number]] ?? value : value}</bdi></dd></div>)}</dl>
        </details>
      ) : null}
      {applied ? <p className="admin-care-templates__note" role="status">{t.applied(applied.name)}{changed.length ? ` ${t.edited} ${changed.map((key) => careFieldLabel(key, isArabic)).join(", ")}` : ""}</p> : null}
      {editor ? (
        <div className="admin-care-templates__editor" onKeyDown={holdEnter}>
          {!editor.id && Object.keys(editor.values).length ? (
            <div className="admin-care-templates__wide admin-care-templates__filled">
              <span>{t.filled}</span>
              <button type="button" className="admin-care-templates__action" onClick={() => setEditor({ ...editor, values: {} })}>{t.blank}</button>
            </div>
          ) : null}
          <label className="admin-care-templates__wide">{t.name}<input maxLength={80} value={editor.name} onChange={(event) => setEditor({ ...editor, name: event.target.value })} /></label>
          <div className="segmented segmented--small admin-care-templates__wide" role="group" aria-label={isArabic ? "لغة القالب" : "Template language"}>
            <button type="button" aria-pressed={editorLanguage === "en"} onClick={() => setEditorLanguage("en")}>EN</button>
            <button type="button" aria-pressed={editorLanguage === "ar"} onClick={() => setEditorLanguage("ar")} lang="ar">عربي</button>
          </div>
          {CARE_KEYS.filter((key) => key === "careLevel" || key.endsWith("Ar") === (editorLanguage === "ar")).map((key) => key === "careLevel" ? (
            <label key={key} className="admin-care-templates__wide">{careFieldLabel(key, isArabic)}<select aria-label={`${t.title}: ${careFieldLabel(key, isArabic)}`} value={editor.values[key] ?? ""} onChange={(event) => change(key, event.target.value)}><option value="">{t.none}</option>{LEVELS.map((level) => <option key={level} value={level}>{t.levels[level]}</option>)}</select></label>
          ) : (
            <label key={key}>{careFieldLabel(key, isArabic)}<input aria-label={`${t.title}: ${careFieldLabel(key, isArabic)}`} dir={key.endsWith("Ar") ? "rtl" : "ltr"} maxLength={MAX_LENGTH[key]} value={editor.values[key] ?? ""} onChange={(event) => change(key, event.target.value)} /></label>
          ))}
          <div className="admin-care-templates__wide admin-care-templates__editor-actions">
            <button type="button" className="admin-care-templates__primary" disabled={save.isPending || editor.name.trim().length < 2} onClick={saveEditor}>{save.isPending ? t.saving : t.save}</button>
            <button type="button" className="admin-care-templates__action" onClick={() => { setEditor(null); setMessage(""); }}>{t.cancel}</button>
          </div>
        </div>
      ) : null}
      <p className="admin-care-templates__message" aria-live="polite">{message}</p>
    </div>
  );
}
