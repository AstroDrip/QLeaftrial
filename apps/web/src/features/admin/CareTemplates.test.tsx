import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CareTemplateBar, templateValues } from "./CareTemplates";
import { adminApi, type CareTemplate } from "./admin-api";

const template: CareTemplate = { id: "t1", name: "Tropical", light: "Bright", lightAr: "ساطع", watering: null, wateringAr: null, humidity: null, humidityAr: null, soil: null, soilAr: null, temperature: null, temperatureAr: null, careLevel: "easy", handlingNote: null, handlingNoteAr: null };
const show = (onApply = vi.fn()) => {
  vi.spyOn(adminApi, "careTemplates").mockResolvedValue({ items: [template] });
  render(<QueryClientProvider client={new QueryClient()}><CareTemplateBar values={{}} onApply={onApply} isArabic={false} /></QueryClientProvider>);
  return onApply;
};
afterEach(() => vi.restoreAllMocks());

describe("care templates", () => {
  it("copies only the fields the template fills", () => {
    expect(templateValues(template)).toEqual({ light: "Bright", lightAr: "ساطع", careLevel: "easy" });
  });

  it("applies the chosen template only when asked", async () => {
    const onApply = show();
    await screen.findByRole("option", { name: "Tropical" });
    fireEvent.change(screen.getByLabelText("Choose a template"), { target: { value: "t1" } });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Apply template" }));
    expect(onApply).toHaveBeenCalledWith({ light: "Bright", lightAr: "ساطع", careLevel: "easy" });
  });
});
