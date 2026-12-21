/**
 * Custom table actions + helpers for the List Report (ported from the V2 View1.controller.js):
 *  - Subtotal      → V2 onOpenColumnSelector + onGenerateSubtotals: subtotal rows are shown IN the report table area
 *                    (same columns, yellow/bold subtotal rows), totals in the table toolbar
 *  - Update Plants → V2 onUpdatePlant + onPlantValueHelp (API_SALES_ORDER_SRV, A_SalesOrderItem.ProductionPlant)
 *  - computeTotals → V2 "totalBox" (Total Order Quantity / Total Net Line Value)
 *
 * Fiori elements calls the toolbar handlers with "this" = ListReport ExtensionAPI
 * and the arguments (oBindingContext, aSelectedContexts).
 * The subtotal table itself is owned by ListReportExt.controller.js (registered via setListReportExtension).
 */
sap.ui.define([
    "sap/m/MessageBox",
    "sap/m/Dialog",
    "sap/m/Button",
    "sap/m/MultiComboBox",
    "sap/ui/core/Item",
    "sap/m/Label",
    "sap/m/Input",
    "sap/m/Text",
    "sap/m/VBox",
    "sap/m/SelectDialog",
    "sap/m/StandardListItem",
    "sap/m/BusyDialog",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator"
], function (MessageBox, Dialog, Button, MultiComboBox, Item, Label, Input, Text, VBox,
    SelectDialog, StandardListItem, BusyDialog, Filter, FilterOperator) {
    "use strict";

    const ENTITY_SET = "/ZC_OPERATIONAL_REPORT";

    // Same grouping choices as the V2 app (onOpenColumnSelector)
    const GROUP_FIELDS = [
        { key: "SoldTo", text: "Sold To Party" },
        { key: "Region", text: "Region" },
        { key: "Material", text: "Material" },
        { key: "MaterialGroup", text: "Material Group" },
        { key: "service_render_date", text: "Service Render Date" },
        { key: "Plant", text: "Plant" }
    ];
    const TEXT_OF = GROUP_FIELDS.reduce((m, f) => { m[f.key] = f.text; return m; }, {});

    let oListReportExt = null;   // set by ListReportExt.controller.js
    let aLastGroupKeys = [];     // remembered like the V2 "columnSelector"
    let oBusy;

    function busy(bOn, sText) {
        if (!oBusy) {
            oBusy = new BusyDialog({ title: "Loading", text: "Please wait..." });
        }
        if (bOn) {
            oBusy.setText(sText || "Please wait...");
            oBusy.open();
        } else {
            oBusy.close();
        }
    }

    function num(v) {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
    }

    /** V2 _removeExactRowDuplicates */
    function removeExactDuplicates(aData) {
        const seen = new Set();
        return (aData || []).filter((o) => {
            if (!o) { return false; }
            const sKey = Object.keys(o).sort().map((k) => k + ":" + String(o[k])).join("|");
            if (seen.has(sKey)) { return false; }
            seen.add(sKey);
            return true;
        });
    }

    /** Reads ALL rows for the filters currently set in the filter bar (not only the rows loaded in the table). */
    async function readAllRows(oExtensionAPI, aSelect) {
        const oModel = oExtensionAPI.getModel();
        const oFilterInfo = oExtensionAPI.getFilters() || {};
        const mParams = { $select: Array.from(new Set(aSelect)).join(",") };
        if (oFilterInfo.search) {
            mParams.$search = oFilterInfo.search;
        }
        const oListBinding = oModel.bindList(ENTITY_SET, null, [], oFilterInfo.filters || [], mParams);
        const aContexts = await oListBinding.requestContexts(0, Infinity);
        const aRows = aContexts.map((c) => Object.assign({}, c.getObject()));
        oListBinding.destroy();
        return removeExactDuplicates(aRows);
    }

    /** V2 onGenerateSubtotals – subtotal row in front of every group, only grouping fields + sums filled */
    function buildSubtotalRows(aRows, aKeys) {
        const groups = new Map();
        let totalQty = 0;
        let totalValue = 0;
        aRows.forEach((r) => {
            const sKey = aKeys.map((k) => r[k] ?? "").join("|");
            if (!groups.has(sKey)) {
                groups.set(sKey, { rows: [], qty: 0, value: 0, values: aKeys.reduce((a, k) => { a[k] = r[k] ?? ""; return a; }, {}) });
            }
            const g = groups.get(sKey);
            g.rows.push(r);
            g.qty += num(r.OrderQuantity);
            g.value += num(r.LineItemNetValue);
            totalQty += num(r.OrderQuantity);
            totalValue += num(r.LineItemNetValue);
        });

        const aOut = [];
        groups.forEach((g) => {
            const sLabel = aKeys.map((k) => (TEXT_OF[k] || k) + ": " + (g.values[k] || "–")).join(" | ");
            aOut.push(Object.assign({}, g.values, {
                isSubtotal: true,
                subtotalText: "Subtotal • " + sLabel,
                OrderQuantity: Number(g.qty.toFixed(3)),
                LineItemNetValue: Number(g.value.toFixed(2))
            }));
            g.rows.forEach((r) => aOut.push(Object.assign({ isSubtotal: false, subtotalText: "" }, r)));
        });
        return {
            rows: aOut,
            groupCount: groups.size,
            itemCount: aRows.length,
            totalQty: Number(totalQty.toFixed(3)),
            totalValue: totalValue.toFixed(2)
        };
    }

    function openGroupingDialog(oExtensionAPI) {
        const oMCB = new MultiComboBox({
            width: "100%",
            selectedKeys: aLastGroupKeys,
            items: GROUP_FIELDS.map((f) => new Item({ key: f.key, text: f.text }))
        });
        const oDialog = new Dialog({
            title: "Select Columns for Grouping",
            contentWidth: "28rem",
            content: [new VBox({ items: [new Label({ text: "Group by", labelFor: oMCB }), oMCB] }).addStyleClass("sapUiSmallMargin")],
            beginButton: new Button({
                text: "OK",
                type: "Emphasized",
                press: () => {
                    const aKeys = oMCB.getSelectedKeys();
                    if (!aKeys.length) {
                        MessageBox.warning("Please select at least one column");
                        return;
                    }
                    aLastGroupKeys = aKeys;
                    oDialog.close();
                    if (oListReportExt) {
                        oListReportExt.showSubtotals(aKeys);
                    }
                }
            }),
            endButton: new Button({ text: "Cancel", press: () => oDialog.close() }),
            afterClose: () => oDialog.destroy()
        });
        oExtensionAPI.addDependent(oDialog);
        oDialog.open();
    }

    // ---------------------------------------------------------------- Update Plants

    function updateOneItem(oV2Model, sOrder, sItem, sPlant) {
        return new Promise((resolve, reject) => {
            const sPath = "/A_SalesOrderItem(SalesOrder='" + encodeURIComponent(sOrder) + "',SalesOrderItem='" + encodeURIComponent(sItem) + "')";
            oV2Model.update(sPath, { ProductionPlant: sPlant }, {
                headers: { "If-Match": "*" },
                refreshAfterChange: false,
                success: () => resolve(),
                error: (err) => reject(err)
            });
        });
    }

    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const isLockError = (oError) => /currently being processed|locked|V1\s*0?42/i.test((oError && (oError.message || oError.responseText)) || "");
    const backendMessage = (err) => {
        try {
            const resp = JSON.parse((err && err.responseText) || "{}");
            return (resp.error && resp.error.message && (resp.error.message.value || resp.error.message)) || (err && err.message) || "Unknown error";
        } catch (e) {
            return (err && err.message) || "Unknown error";
        }
    };

    async function doUpdatePlants(oExtensionAPI, aRows, sPlant, fnAfter) {
        const oV2Model = oExtensionAPI.getModel("API_SALES_ORDER_SRV");
        if (!oV2Model) {
            MessageBox.error("Model API_SALES_ORDER_SRV is not configured in manifest.json.");
            return;
        }
        // one update per Sales Order item; several rows of the same item (different subsequent documents) → once
        const mItems = new Map();
        aRows.forEach((r) => mItems.set(r.SalesOrder + "/" + r.SalesOrderItem, r));
        // group by Sales Order and process sequentially (as in V2: avoids order locks)
        const mByOrder = {};
        mItems.forEach((r) => { (mByOrder[r.SalesOrder] = mByOrder[r.SalesOrder] || []).push(r); });

        let iOk = 0, iFail = 0;
        const aErrors = [];
        busy(true, "Updating plants...");
        try {
            for (const sOrder of Object.keys(mByOrder)) {
                for (const r of mByOrder[sOrder]) {
                    let bOk = false, oErr;
                    for (let attempt = 1; attempt <= 3; attempt++) {
                        try {
                            await updateOneItem(oV2Model, r.SalesOrder, r.SalesOrderItem, sPlant);
                            bOk = true;
                            break;
                        } catch (err) {
                            oErr = err;
                            if (isLockError(err) && attempt < 3) {
                                await wait(800 * attempt);
                                continue;
                            }
                            break;
                        }
                    }
                    if (bOk) {
                        iOk++;
                    } else {
                        iFail++;
                        aErrors.push("SalesOrder: " + r.SalesOrder + ", Item: " + r.SalesOrderItem + ", Error: " + backendMessage(oErr));
                    }
                }
            }
        } finally {
            busy(false);
        }

        if (iFail > 0) {
            MessageBox.error("Plants updated for " + iOk + " records and failed for " + iFail + " records.\n\nDetails:\n" + aErrors.join("\n"),
                { onClose: fnAfter });
        } else {
            MessageBox.success("Plants updated for all " + iOk + " records", { onClose: fnAfter });
        }
    }

    /** Plant value help from the service's own value list for Plant (I_Plant) */
    async function openPlantValueHelp(oExtensionAPI, oInput) {
        try {
            const oMeta = oExtensionAPI.getModel().getMetaModel();
            const mVL = await oMeta.requestValueListInfo(ENTITY_SET + "/Plant", true);
            const oInfo = mVL[""] || mVL[Object.keys(mVL)[0]];
            const oSelect = new SelectDialog({
                title: "Select Plant",
                growing: true,
                items: {
                    path: "/" + oInfo.CollectionPath,
                    template: new StandardListItem({ title: "{Plant}", description: "{PlantName}" })
                },
                search: (oEvent) => {
                    const sValue = oEvent.getParameter("value");
                    oEvent.getSource().getBinding("items").filter(sValue ? [new Filter({ filters: [
                        new Filter("Plant", FilterOperator.Contains, sValue),
                        new Filter("PlantName", FilterOperator.Contains, sValue)
                    ], and: false })] : []);
                },
                confirm: (oEvent) => {
                    const oSel = oEvent.getParameter("selectedItem");
                    if (oSel) { oInput.setValue(oSel.getTitle()); }
                },
                afterClose: () => oSelect.destroy()
            });
            oSelect.setModel(oInfo.$model);
            oExtensionAPI.addDependent(oSelect);
            oSelect.open();
        } catch (e) {
            MessageBox.error("Plant value help could not be loaded.\n\n" + ((e && e.message) || e));
        }
    }

    /** V2 Update Plant dialog. aRows: [{SalesOrder, SalesOrderItem, Plant}] */
    function openUpdatePlantDialog(oExtensionAPI, aRows, fnAfter) {
        if (!aRows.length) {
            MessageBox.warning("Please select record(s) to update");
            return;
        }
        const aCurrent = Array.from(new Set(aRows.map((r) => r.Plant).filter(Boolean)));
        const oInput = new Input({
            placeholder: "e.g., 14DM",
            showValueHelp: true,
            maxLength: 4,
            valueHelpRequest: () => openPlantValueHelp(oExtensionAPI, oInput)
        });
        const oDialog = new Dialog({
            title: "Update Plant",
            contentWidth: "24rem",
            content: [new VBox({
                items: [
                    new Text({ text: "Selected items: " + aRows.length }),
                    new Text({ text: "Current Plant : " + (aCurrent.join(", ") || "–") }).addStyleClass("sapUiTinyMarginTop"),
                    new Label({ text: "Enter Plant:", labelFor: oInput, required: true }).addStyleClass("sapUiSmallMarginTop"),
                    oInput
                ]
            }).addStyleClass("sapUiSmallMargin")],
            beginButton: new Button({
                text: "OK",
                type: "Emphasized",
                press: async () => {
                    const sPlant = (oInput.getValue() || "").trim().toUpperCase();
                    if (!sPlant) {
                        MessageBox.error("Please enter a plant value");
                        return;
                    }
                    oDialog.close();
                    await doUpdatePlants(oExtensionAPI, aRows, sPlant, fnAfter);
                }
            }),
            endButton: new Button({ text: "Cancel", press: () => oDialog.close() }),
            afterClose: () => oDialog.destroy()
        });
        oExtensionAPI.addDependent(oDialog);
        oDialog.open();
    }

    return {
        GROUP_FIELDS: GROUP_FIELDS,
        busy: busy,
        readAllRows: readAllRows,
        buildSubtotalRows: buildSubtotalRows,
        openGroupingDialog: openGroupingDialog,
        openUpdatePlantDialog: openUpdatePlantDialog,

        setListReportExtension: function (oExt) {
            oListReportExt = oExt;
        },

        /** V2 "totalBox": totals of all rows for the current filters (duplicates removed, as in V2) */
        computeTotals: async function (oExtensionAPI) {
            const aRows = await readAllRows(oExtensionAPI, ["SalesOrder", "SalesOrderItem", "SubsequentDocument",
                "SubsequentDocumentItem", "OrderQuantity", "LineItemNetValue"]);
            let qty = 0, value = 0;
            aRows.forEach((r) => { qty += num(r.OrderQuantity); value += num(r.LineItemNetValue); });
            return { qty: Number(qty.toFixed(3)), value: value.toFixed(2), count: aRows.length };
        },

        /** Toolbar button "Subtotal" */
        onSubtotal: function () {
            openGroupingDialog(this);
        },

        /** Toolbar button "Update Plants" (requires selection) */
        onUpdatePlant: async function (oBindingContext, aSelectedContexts) {
            const oExtensionAPI = this;
            const aCtx = (aSelectedContexts && aSelectedContexts.length ? aSelectedContexts : oExtensionAPI.getSelectedContexts()) || [];
            if (!aCtx.length) {
                MessageBox.warning("Please select record(s) to update");
                return;
            }
            // Plant may be a hidden column (not in $select) → request the needed properties explicitly
            const aRows = await Promise.all(aCtx.map(async (c) => {
                const [SalesOrder, SalesOrderItem, Plant] = await c.requestProperty(["SalesOrder", "SalesOrderItem", "Plant"]);
                return { SalesOrder, SalesOrderItem, Plant };
            }));
            openUpdatePlantDialog(oExtensionAPI, aRows, () => oExtensionAPI.refresh());
        }
    };
});
