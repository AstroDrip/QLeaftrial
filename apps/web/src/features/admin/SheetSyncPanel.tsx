import { useId } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSiteLanguage } from "../../app/providers";
import { adminApi } from "./admin-api";

export function SheetSyncPanel() {
  const { isArabic } = useSiteLanguage();
  const titleId = useId();
  const t = isArabic ? { sheetTitle: "جدول Google", sheetBody: "تُضاف الطلبات التي تم توصيلها ودفعها تلقائيًا إلى جدول Google. يمكنك أيضًا مزامنتها يدويًا في أي وقت.", sheetOff: "غير مفعّل بعد. أضف بيانات حساب الخدمة في إعدادات الخادم (انظر دليل النشر).", sheetOpen: "فتح الجدول", sheetSync: "مزامنة كل الطلبات الآن", sheetSyncing: "جارٍ المزامنة…", sheetDone: (count: number, tab: string) => (count ? `تم تحديث ${count} طلب في ورقة "${tab}".` : `لا توجد طلبات تم توصيلها ودفعها بعد. يُضاف الطلب إلى ورقة "${tab}" عندما يتم توصيله ودفعه.`), sheetFailed: "تعذرت المزامنة. تحقق من مشاركة الجدول مع حساب الخدمة ثم حاول مجددًا.", sheetOn: (tab: string) => `متصل بالورقة "${tab}".` }
    : { sheetTitle: "Google Sheet", sheetBody: "Delivered orders that have been paid are added to your Google Sheet automatically. You can also sync them all by hand at any time.", sheetOff: "Not set up yet. Add the service-account details in the server settings (see the deployment guide).", sheetOpen: "Open sheet", sheetSync: "Sync all orders now", sheetSyncing: "Syncing…", sheetDone: (count: number, tab: string) => (count ? `Updated ${count} order${count === 1 ? "" : "s"} in the "${tab}" tab.` : `No delivered, paid orders yet. An order is added to the "${tab}" tab once it is marked Delivered and Paid.`), sheetFailed: "The sync failed. Check that the sheet is shared with the service account, then try again.", sheetOn: (tab: string) => `Connected to the "${tab}" tab.` };
  const client = useQueryClient();
  const sheets = useQuery({ queryKey: ["admin", "sheets"], queryFn: adminApi.sheetsStatus, retry: false });
  const syncing = useIsMutating({ mutationKey: ["admin", "sheets", "sync"] }) > 0;
  const syncSheets = useMutation({ mutationKey: ["admin", "sheets", "sync"], mutationFn: adminApi.syncSheets, onSuccess: () => { void client.invalidateQueries({ queryKey: ["admin", "orders"] }); } });
  return (<section className="admin-sheet-sync" aria-labelledby={titleId}>
        <div>
          <h2 id={titleId}>{t.sheetTitle}</h2>
          <p>{t.sheetBody}</p>
          {sheets.isError ? <p role="alert">{t.sheetFailed}</p> : null}
          {sheets.isSuccess ? <p className="admin-sheet-sync__status">{sheets.data.configured ? t.sheetOn(sheets.data.tab ?? "Orders") : t.sheetOff}</p> : null}
          {syncSheets.isSuccess ? <p role="status" className="admin-sheet-sync__ok">{t.sheetDone(syncSheets.data.synced, sheets.data?.tab ?? "Orders")}</p> : null}
          {syncSheets.isError ? <p role="alert" className="admin-sheet-sync__error">{t.sheetFailed}</p> : null}
        </div>
        {sheets.data?.configured ? (
          <div className="admin-actions">
            {sheets.data.sheetUrl ? <a className="primary-button primary-button--secondary" href={sheets.data.sheetUrl} target="_blank" rel="noreferrer">{t.sheetOpen}</a> : null}
            <button type="button" className="primary-button" disabled={syncing} onClick={() => syncSheets.mutate()}>{syncing ? t.sheetSyncing : t.sheetSync}</button>
          </div>
        ) : null}
      </section>);
}
