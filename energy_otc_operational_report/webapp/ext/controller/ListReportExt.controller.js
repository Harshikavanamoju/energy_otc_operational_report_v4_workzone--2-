/**
 * List Report controller extension (ported from the V2 app View1.controller.js):
 *  - Defaults: Creation Date = Today -183 days … today (also set in manifest.json) and Order Status = "Open"
 *  - Totals in the table toolbar after every Go: "Total Order Quantity: … Total Net Line Value: …" (V2 totalBox)
 *  - Subtotals on the same page: the report table is replaced by a table with the same columns plus yellow
 *    subtotal rows (V2 onGenerateSubtotals); "Remove Subtotals" brings the standard table back.
 */
sap.ui.define([
    "sap/ui/core/mvc/ControllerExtension",
    "zns/zfotc/energyotcoperationalreport/ext/controller/CustomActions",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/model/json/JSONModel",
    "sap/ui/core/format/DateFormat",
    "sap/ui/core/format/NumberFormat",
    "sap/ui/table/Table",
    "sap/ui/table/Column",
    "sap/ui/table/RowSettings",
    "sap/m/OverflowToolbar",
    "sap/m/ToolbarSpacer",
    "sap/m/Title",
    "sap/m/Text",
    "sap/m/Label",
    "sap/m/Button",
    "sap/m/MessageBox",
    "sap/ui/mdc/actiontoolbar/ActionToolbarAction",
    "sap/base/Log"
], function (ControllerExtension, CustomActions, Filter, FilterOperator, JSONModel, DateFormat, NumberFormat,
    UITable, UIColumn, RowSettings, OverflowToolbar, ToolbarSpacer, Title, Text, Label, Button, MessageBox,
    ActionToolbarAction, Log) {
    "use strict";

    const ENTITY = "ZC_OPERATIONAL_REPORT";
    const FILTERBAR_ID = "fe::FilterBar::" + ENTITY;
    const TABLE_ID = "fe::table::" + ENTITY + "::LineItem";
    // columns always shown first in the subtotal table (V2 order), after the grouping columns
    const LEAD_COLUMNS = [
        { path: "SalesOrder" },
        { path: "SalesOrderItem" },
        { path: "OrderQuantity", unit: "OrderQuantityUnit", type: "Decimal" },
        { path: "LineItemNetValue", unit: "TransactionCurrency", type: "Decimal" }
    ];

    const oDateFormat = DateFormat.getDateInstance({ style: "medium" });
    const oNumberFormat = NumberFormat.getFloatInstance({ groupingEnabled: true, maxFractionDigits: 3 });

    function formatValue(vValue, sType) {
        if (vValue === null || vValue === undefined || vValue === "") {
            return "";
        }
        if (sType === "Date" && typeof vValue === "string" && /^\d{4}-\d{2}-\d{2}$/.test(vValue)) {
            const a = vValue.split("-");
            return oDateFormat.format(new Date(Number(a[0]), Number(a[1]) - 1, Number(a[2])));
        }
        if ((sType === "Decimal" || sType === "Double" || sType === "Int") && vValue !== "" && !isNaN(Number(vValue))) {
            return oNumberFormat.format(Number(vValue));
        }
        return String(vValue);
    }

    return ControllerExtension.extend("zns.zfotc.energyotcoperationalreport.ext.controller.ListReportExt", {
        override: {
            onInit: function () {
                CustomActions.setListReportExtension(this);
            },
            onAfterRendering: function () {
                if (this._bInitDone) {
                    return;
                }
                this._bInitDone = true;
                this._applyDefaults().catch((e) => Log.error("Default filter values could not be set", e));
                const oFilterBar = this.base.getView().byId(FILTERBAR_ID);
                if (oFilterBar && oFilterBar.attachSearch) {
                    oFilterBar.attachSearch(() => this._onSearch());
                }
            }
        },

        // ------------------------------------------------------------------ defaults

        _applyDefaults: async function () {
            const oFilterBar = this.base.getView().byId(FILTERBAR_ID);
            if (!oFilterBar) {
                return;
            }
            if (oFilterBar.waitForInitialization) {
                await oFilterBar.waitForInitialization();
            }
            const mConditions = (oFilterBar.getConditions && oFilterBar.getConditions()) || {};
            // Creation Date: last ~6 months → today (V2 default). manifest.json sets the same default;
            // this is the fallback in case the manifest setting is missing (e.g. overwritten by Page Map).
            if (!(mConditions.CreationDate && mConditions.CreationDate.length)) {
                const dTo = new Date();
                const dFrom = new Date(dTo);
                dFrom.setMonth(dFrom.getMonth() - 6);
                const fmt = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
                await this.base.getExtensionAPI().setFilterValues("CreationDate", "BT", [fmt(dFrom), fmt(dTo)]);
            }
            // Order Status: "Open" (V2 filtered open_status_desc = "Open"; V4 filters on the code open_status)
            if (!(mConditions.open_status && mConditions.open_status.length)) {
                const sCode = await this._getOpenStatusCode();
                if (sCode) {
                    await this.base.getExtensionAPI().setFilterValues("open_status", "EQ", sCode);
                }
            }
        },

        /** Looks up the code whose description is "Open" in the Order Status value help (ZCDS_OTC_SD_STATUS). */
        _getOpenStatusCode: async function () {
            try {
                const oMeta = this.base.getView().getModel().getMetaModel();
                const mVL = await oMeta.requestValueListInfo("/" + ENTITY + "/open_status", true);
                const oInfo = mVL[""] || mVL[Object.keys(mVL)[0]];
                const oBinding = oInfo.$model.bindList("/" + oInfo.CollectionPath, null, [],
                    [new Filter("open_status_description", FilterOperator.EQ, "Open")], { $select: "open_status,open_status_description" });
                const aCtx = await oBinding.requestContexts(0, 1);
                const sCode = aCtx.length ? aCtx[0].getProperty("open_status") : "";
                oBinding.destroy();
                return sCode;
            } catch (e) {
                Log.warning("Order Status 'Open' could not be determined", e);
                return "";
            }
        },

        // ------------------------------------------------------------------ Go / totals

        _onSearch: function () {
            this._showTotals();
            if (this._aGroupKeys) {
                // V2: after Go the chosen subtotals are applied again
                this.showSubtotals(this._aGroupKeys);
            }
        },

        _getTotalsText: function () {
            if (!this._oTotalsText) {
                this._oTotalsText = new Text({ text: "", wrapping: false }).addStyleClass("sapUiSmallMarginEnd");
            }
            if (!this._oTotalsText.getParent()) {
                // the toolbar of the report table (sap.ui.mdc.ActionToolbar, id "<table id>-toolbar")
                const oMdcTable = this.base.getView().byId(TABLE_ID);
                const sToolbarId = oMdcTable && oMdcTable.getId() + "-toolbar";
                const oToolbar = sToolbarId && (sap.ui.core.Element.getElementById
                    ? sap.ui.core.Element.getElementById(sToolbarId) : sap.ui.getCore().byId(sToolbarId));
                if (oToolbar && oToolbar.insertAction) {
                    // right side, in front of "Subtotal" / "Update Plants" – like the V2 app
                    oToolbar.insertAction(new ActionToolbarAction({ action: this._oTotalsText }), 0);
                }
            }
            return this._oTotalsText;
        },

        _showTotals: async function () {
            const oAPI = this.base.getExtensionAPI();
            const oText = this._getTotalsText();
            const iRun = (this._iTotalsRun = (this._iTotalsRun || 0) + 1);
            oText.setText("Calculating totals...");
            try {
                const t = await CustomActions.computeTotals(oAPI);
                if (iRun !== this._iTotalsRun) {
                    return; // a newer search is running
                }
                this._sTotals = "Total Order Quantity: " + t.qty + "     Total Net Line Value: " + t.value;
                oText.setText(this._sTotals);
            } catch (e) {
                Log.error("Totals could not be calculated", e);
                if (iRun === this._iTotalsRun) {
                    oText.setText("");
                }
            }
        },

        // ------------------------------------------------------------------ subtotals on the page

        /** Column definitions for the subtotal table: grouping columns, V2 lead columns, then the visible report columns. */
        _getColumnDefs: async function (aKeys) {
            const oView = this.base.getView();
            const oMeta = oView.getModel().getMetaModel();
            const sTypePath = "/" + ENTITY + "/";
            const labelOf = (sPath) => oMeta.getObject(sTypePath + sPath + "@com.sap.vocabularies.Common.v1.Label") ||
                (CustomActions.GROUP_FIELDS.find((f) => f.key === sPath) || {}).text || sPath;
            const typeOf = (sPath) => ((oMeta.getObject(sTypePath + sPath + "/$Type") || "").split(".").pop());

            const aDefs = [];
            const seen = new Set();
            const add = (d) => {
                if (!d.path || seen.has(d.path)) { return; }
                seen.add(d.path);
                aDefs.push({ path: d.path, unit: d.unit || "", type: d.type || typeOf(d.path), label: d.label || labelOf(d.path) });
            };
            aKeys.forEach((k) => add({ path: k }));
            LEAD_COLUMNS.forEach(add);

            const oMdcTable = oView.byId(TABLE_ID);
            if (oMdcTable) {
                await oMdcTable.awaitPropertyHelper();
                const oPH = oMdcTable.getPropertyHelper();
                oMdcTable.getColumns().forEach((oCol) => {
                    const sKey = oCol.getPropertyKey ? oCol.getPropertyKey() : oCol.getDataProperty();
                    const oProp = oPH.getProperty(sKey) || {};
                    const sBase = (oProp.propertyInfos && oProp.propertyInfos[0]) || sKey;
                    const oBase = oPH.getProperty(sBase) || oProp;
                    const sPath = oBase.path || (String(sBase).indexOf("::") < 0 ? sBase : "");
                    add({ path: sPath, unit: oBase.unit, label: oCol.getHeader() });
                });
            }
            return aDefs;
        },

        showSubtotals: async function (aKeys) {
            const oAPI = this.base.getExtensionAPI();
            CustomActions.busy(true, "Calculating subtotals...");
            try {
                const aDefs = await this._getColumnDefs(aKeys);
                const aSelect = ["SalesOrder", "SalesOrderItem", "SubsequentDocument", "SubsequentDocumentItem", "Plant"]
                    .concat(aDefs.map((d) => d.path), aDefs.map((d) => d.unit).filter(Boolean));
                const aRows = await CustomActions.readAllRows(oAPI, aSelect);
                const oResult = CustomActions.buildSubtotalRows(aRows, aKeys);
                this._aGroupKeys = aKeys;
                this._renderSubtotalTable(aKeys, aDefs, oResult);
            } catch (e) {
                MessageBox.error("Subtotals could not be calculated.\n\n" + ((e && e.message) || e));
            } finally {
                CustomActions.busy(false);
            }
        },

        removeSubtotals: function () {
            this._aGroupKeys = null;
            const oPage = this.base.getView().byId("fe::ListReport");
            if (oPage && this._oStandardContent) {
                this.base.getView().removeDependent(this._oStandardContent);
                oPage.setContent(this._oStandardContent);
            }
            if (this._oSubTable) {
                this._oSubTable.destroy();
                this._oSubTable = null;
            }
        },

        _renderSubtotalTable: function (aKeys, aDefs, oResult) {
            const oView = this.base.getView();
            const oAPI = this.base.getExtensionAPI();
            const oModel = new JSONModel(oResult);
            oModel.setSizeLimit(1000000);

            if (this._oSubTable) {
                this._oSubTable.destroy();
            }
            const aColumns = [new UIColumn({
                width: "16rem",
                label: new Label({ text: "Subtotal" }),
                template: new Text({ text: "{sub>subtotalText}", wrapping: false })
            })].concat(aDefs.map((d) => new UIColumn({
                width: d.type === "Decimal" || d.type === "Double" ? "10rem" : "9rem",
                hAlign: d.type === "Decimal" || d.type === "Double" || d.type === "Int" ? "End" : "Begin",
                label: new Label({ text: d.label, wrapping: false }),
                template: new Text({
                    wrapping: false,
                    text: {
                        parts: [{ path: "sub>" + d.path }, { path: "sub>" + (d.unit || "__none__") }],
                        formatter: (v, u) => {
                            const s = formatValue(v, d.type);
                            return s && u ? s + " " + u : s;
                        }
                    }
                })
            })));

            const oTable = new UITable({
                selectionMode: "MultiToggle",
                visibleRowCountMode: "Auto",
                minAutoRowCount: 10,
                rows: "{sub>/rows}",
                columns: aColumns,
                rowSettingsTemplate: new RowSettings({ highlight: "{= ${sub>isSubtotal} ? 'Warning' : 'None' }" }),
                extension: new OverflowToolbar({
                    content: [
                        new Title({ text: "Subtotals by " + aKeys.map((k) => (CustomActions.GROUP_FIELDS.find((f) => f.key === k) || {}).text || k).join(", ") +
                            " (" + oResult.groupCount + " groups, " + oResult.itemCount + " items)" }),
                        new ToolbarSpacer(),
                        new Text({ text: "Total Order Quantity: " + oResult.totalQty + "     Total Net Line Value: " + oResult.totalValue, wrapping: false }),
                        new Button({ text: "Subtotal", press: () => CustomActions.openGroupingDialog(oAPI) }),
                        new Button({ text: "Update Plants", press: () => this._updatePlantsFromSubtotals() }),
                        new Button({ icon: "sap-icon://excel-attachment", tooltip: "Export to Excel", press: () => this._exportSubtotals(aDefs, oResult) }),
                        new Button({ text: "Remove Subtotals", type: "Emphasized", press: () => this.removeSubtotals() })
                    ]
                })
            });
            oTable.setModel(oModel, "sub");

            // V2: subtotal rows cannot be selected
            oTable.attachRowSelectionChange((oEvent) => {
                if (!oEvent.getParameter("userInteraction")) { return; }
                (oEvent.getParameter("rowIndices") || []).forEach((i) => {
                    const oCtx = oTable.getContextByIndex(i);
                    if (oCtx && oCtx.getProperty("isSubtotal")) {
                        oTable.removeSelectionInterval(i, i);
                    }
                });
            });
            // V2: subtotal rows yellow + bold
            const paint = () => this._paintSubtotalRows(oTable);
            oTable.attachRowsUpdated(paint);
            oTable.addEventDelegate({ onAfterRendering: paint });

            this._oSubTable = oTable;
            const oPage = oView.byId("fe::ListReport");
            if (!this._oStandardContent) {
                this._oStandardContent = oPage.getContent();
            }
            if (oPage.getContent() === this._oStandardContent) {
                oPage.removeAggregation("content", this._oStandardContent, true);
                oView.addDependent(this._oStandardContent);
            }
            oPage.setContent(oTable);
        },

        _paintSubtotalRows: function (oTable) {
            (oTable.getRows() || []).forEach((oRow) => {
                const oCtx = oRow.getBindingContext("sub");
                const bSub = !!(oCtx && oCtx.getProperty("isSubtotal"));
                const mRefs = oRow.getDomRefs ? oRow.getDomRefs(true) : null;
                if (!mRefs) { return; }
                [mRefs.row, mRefs.rowFixedPart, mRefs.rowScrollPart, mRefs.rowSelector].filter(Boolean).forEach(($el) => {
                    $el.find("td").addBack("td").css({ backgroundColor: bSub ? "#ffe9a8" : "" });
                    $el.find(".sapMText").css({ fontWeight: bSub ? "700" : "" });
                });
                if (mRefs.rowSelector) {
                    mRefs.rowSelector.css({ opacity: bSub ? 0.45 : "", pointerEvents: bSub ? "none" : "" });
                }
            });
        },

        _updatePlantsFromSubtotals: function () {
            const oTable = this._oSubTable;
            const aRows = (oTable.getSelectedIndices() || [])
                .map((i) => oTable.getContextByIndex(i))
                .filter((c) => c && !c.getProperty("isSubtotal"))
                .map((c) => ({ SalesOrder: c.getProperty("SalesOrder"), SalesOrderItem: c.getProperty("SalesOrderItem"), Plant: c.getProperty("Plant") }));
            // after the update: run Go again → totals and the same subtotals are rebuilt (as in V2)
            CustomActions.openUpdatePlantDialog(this.base.getExtensionAPI(), aRows, () => this.base.getExtensionAPI().refresh());
        },

        _exportSubtotals: function (aDefs, oResult) {
            sap.ui.require(["sap/ui/export/Spreadsheet", "sap/ui/export/library"], (Spreadsheet, exportLibrary) => {
                const EdmType = exportLibrary.EdmType;
                const aColumns = [{ label: "Subtotal", property: "subtotalText", type: EdmType.String, width: 40 }];
                aDefs.forEach((d) => {
                    const bNum = d.type === "Decimal" || d.type === "Double" || d.type === "Int";
                    aColumns.push({ label: d.label, property: d.path, type: bNum ? EdmType.Number : EdmType.String });
                    if (d.unit) {
                        aColumns.push({ label: d.label + " Unit", property: d.unit, type: EdmType.String });
                    }
                });
                const aData = oResult.rows.concat([{ subtotalText: "GRAND TOTAL", OrderQuantity: oResult.totalQty, LineItemNetValue: Number(oResult.totalValue) }]);
                const oSheet = new Spreadsheet({ workbook: { columns: aColumns }, dataSource: aData, fileName: "OTC_Report_Subtotals.xlsx", worker: false });
                oSheet.build().finally(() => oSheet.destroy());
            });
        }
    });
});
