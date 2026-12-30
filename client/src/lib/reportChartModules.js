let pending;
let ready;
export const loadedReportChart = (name) => ready?.[name];
export const loadReportCharts = () => pending ||= import('../components/reports/ReportCharts').then((module) => (ready = module)).catch((error) => { pending = undefined; throw error; });
