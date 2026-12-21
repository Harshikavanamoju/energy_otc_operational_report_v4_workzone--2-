sap.ui.define([
    "sap/fe/test/JourneyRunner",
	"zns/zfotc/energyotcoperationalreport/test/integration/pages/ZC_OPERATIONAL_REPORTList.gen",
	"zns/zfotc/energyotcoperationalreport/test/integration/pages/ZC_OPERATIONAL_REPORTObjectPage.gen"
], function (JourneyRunner, ZC_OPERATIONAL_REPORTListGenerated, ZC_OPERATIONAL_REPORTObjectPageGenerated) {
    'use strict';

    const runner = new JourneyRunner({
        launchUrl: sap.ui.require.toUrl('zns/zfotc/energyotcoperationalreport') + '/test/flp.html#app-preview',
        pages: {
			onTheZC_OPERATIONAL_REPORTListGenerated: ZC_OPERATIONAL_REPORTListGenerated,
			onTheZC_OPERATIONAL_REPORTObjectPageGenerated: ZC_OPERATIONAL_REPORTObjectPageGenerated
        },
        async: true
    });

    return runner;
});

