# Energy OTC Operational Report (OData V4, Fiori elements List Report)

Service: `/sap/opu/odata4/sap/zui_otcoperationalreport_o4/srvd/sap/zui_otcoperationalreport/0001/`
Plant update: `API_SALES_ORDER_SRV` (OData V2), entity `A_SalesOrderItem`, field `ProductionPlant`.

## V2 → V4 comparison

| V2 feature | Status in V4 app | Where |
|---|---|---|
| Filter fields (all V2 fields + more) | Already there, unchanged | Backend `UI.SelectionFields` |
| Table columns | Already there, unchanged | Backend `UI.LineItem` |
| Creation Date default: last 6 months → today | **Added** (Today −183 / +0 days, relative) | `manifest.json` → SelectionFields → filterFields → CreationDate |
| Order Status default "Open" | **Added** (code looked up in the status value help by description "Open") | `ext/controller/ListReportExt.controller.js` |
| Calendar for date filters | **Added**: date-range picker for Creation Date, Document Date, ETA Customer Date, ETD Date, Material Availability Date, Goods Issue Date, Billing Date, Subsequent Doc. Creation Date. Same backend fields, sent in `$filter` | `annotations/annotation.xml` (FilterExpressionRestrictions = SingleRange) |
| No auto-load; data on Go | **Added** (`initialLoad: Disabled`) | `manifest.json` |
| Subtotal button (group by Sold To, Region, Material, Material Group, Service Render Date, Plant) | **Added** on the same page: the report table switches to a table with the same columns plus yellow subtotal rows (re-applied after Go and after Update Plants); Remove Subtotals switches back; Excel export | `CustomActions.js` → `onSubtotal`, `ListReportExt.controller.js` → `showSubtotals` |
| Total Order Quantity / Total Net Line Value | **Added** in the table toolbar after every Go (and in the subtotal table) | `ListReportExt.controller.js` → `_showTotals` |
| Remove exact duplicate rows | **Added** for subtotals/totals | `CustomActions.js` |
| Update Plants (selected rows, plant value help, sequential updates per order, retry on lock, success/error summary, refresh) | **Added** | `CustomActions.js` → `onUpdatePlant`, `manifest.json` (API_SALES_ORDER_SRV model) |
| Navigation Sales Order → SalesOrder app | **Added** as Sales Order link (semantic object `SalesOrder`) | `annotations/annotation.xml` |
| Excel export, column settings, sort, group, column move/resize, copy, variants | Standard in Fiori elements (no code needed) | — |
| Default Sales Organization from the user's e-mail | **Not possible yet**: the V4 service has no e-mail value help (`ZCDS_OTC_EMAIL`). Needs backend | — |

## Run

- `npm install`
- `npm start` – against S/4 (BAS destination `S4BasicAuthXAD201_BAS`)
- `npm run start-mock` – offline with mock data (incl. API_SALES_ORDER_SRV mock for Update Plants)

## Deploy to SAP Build Work Zone (HTML5 repository, managed approuter)

Prerequisites in the BTP subaccount:
1. Subscriptions: **SAP Build Work Zone, standard edition** and a Cloud Foundry space you can deploy to.
2. Destination to S/4 (Cloud Connector, `ProxyType: OnPremise`), named **`S4BasicAuthXAD201_BAS`**,
   with additional properties `HTML5.DynamicDestination=true`, `WebIDEEnabled=true`, `WebIDEUsage=odata_gen,odata_abap`, and `sap-client` if needed.
   Different name? Change it in `webapp/xs-app.json` (two routes).
3. In S/4 the users need authorization for both services (`ZUI_OTCOPERATIONALREPORT_O4` and `API_SALES_ORDER_SRV`).

Steps (BAS terminal, in the project folder):
1. `npm install`
2. `cf login -a <API endpoint of your subaccount>` and select org/space
3. `npm run build:mta` → `mta_archives/zns-zfotc-energyotcoperationalreport_1.0.0.mtar`
4. `npm run deploy` (or `cf deploy mta_archives/zns-zfotc-energyotcoperationalreport_1.0.0.mtar`)
5. Check: BTP cockpit → HTML5 Applications → `znszfotcenergyotcoperationalreport` → open it once.
6. Work Zone → **Channel Manager** → HTML5 Apps → Refresh.
7. **Content Manager → Content Explorer** → HTML5 Apps → select *Energy OTC Operational Report* → Add.
8. My Content: create (or reuse) a **Group**, a **Catalog** and a **Role**, add the app to each; add the role to the **Everyone** role or to a role collection.
9. **Site Directory** → open your site → the tile appears in the group.
10. Assign the generated role collection (`~…_<Role>`) to the users in the BTP cockpit (Security → Role Collections).

Undeploy: `npm run undeploy`.
