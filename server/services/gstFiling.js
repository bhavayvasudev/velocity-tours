const DEFAULT_SETTINGS = Object.freeze({ frequency: 'quarterly', stateCode: '07', startPeriod: '2026-10', overrides: {} });
// GST state codes: the northern/eastern group files quarterly GSTR-3B on 24th.
const STATES_24 = new Set(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '38']);
const STATE_NAMES = { '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh' };
const dayNumber = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
function kolkataDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const value = (type) => parts.find((p) => p.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}
function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(dayNumber(value)) && new Date(dayNumber(value) * 86400000).toISOString().slice(0, 10) === value;
}
function validateSettings(data) {
  if (!['monthly', 'quarterly'].includes(data.frequency) || !STATE_NAMES[data.stateCode] || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(data.startPeriod || '')) throw new Error('Choose a valid filing frequency, registered state and first reporting period.');
  if (data.frequency === 'quarterly' && ![1, 4, 7, 10].includes(Number(data.startPeriod.slice(5)))) throw new Error('A quarterly period must start in January, April, July or October.');
  const overrides = data.overrides || {};
  if (Array.isArray(overrides) || typeof overrides !== 'object' || Object.keys(overrides).length > 500) throw new Error('Invalid filing deadline overrides.');
  for (const [key, date] of Object.entries(overrides)) {
    if (!/^GSTR-(1|3B):20\d{2}-(0[1-9]|1[0-2])(?:-Q)?$/.test(key) || !validDate(date)) throw new Error('Overrides need a return, reporting period and valid calendar date.');
  }
  return { frequency: data.frequency, stateCode: data.stateCode, startPeriod: data.startPeriod, overrides };
}
function buildFilings(settings, filed = [], now = new Date()) {
  validateSettings(settings);
  const today = kolkataDate(now);
  const todayNumber = dayNumber(today);
  const [startYear, startMonth] = settings.startPeriod.split('-').map(Number);
  const last = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  const step = settings.frequency === 'quarterly' ? 3 : 1;
  const statuses = new Map(filed.map((row) => [`${row.returnType}:${row.period}`, row]));
  const rows = [];
  for (let date = new Date(Date.UTC(startYear, startMonth - 1, 1)); date <= last; date = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + step, 1))) {
    const month = date.getUTCMonth();
    const year = date.getUTCFullYear();
    const period = `${date.toISOString().slice(0, 7)}${step === 3 ? '-Q' : ''}`;
    const end = new Date(Date.UTC(year, month + step - 1, 1));
    const periodLabel = step === 3 ? `${date.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })}–${end.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })}` : date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    for (const returnType of ['GSTR-1', 'GSTR-3B']) {
      const key = `${returnType}:${period}`;
      const day = returnType === 'GSTR-1' ? (step === 3 ? 13 : 11) : (step === 3 ? (STATES_24.has(settings.stateCode) ? 24 : 22) : 20);
      const standardDueDate = new Date(Date.UTC(year, month + step, day)).toISOString().slice(0, 10);
      const dueDate = settings.overrides?.[key] || standardDueDate;
      const daysRemaining = dayNumber(dueDate) - todayNumber;
      const status = statuses.get(key);
      const filedAt = status?.filedAt || null;
      const alert = !filedAt && daysRemaining < 10;
      const message = `${returnType} ${daysRemaining < 0 ? 'filing overdue' : daysRemaining === 0 ? 'due today' : daysRemaining === 1 ? 'due tomorrow' : `due in ${daysRemaining} days`}`;
      rows.push({ key, returnType, period, periodLabel, dueDate, standardDueDate, overridden: dueDate !== standardDueDate, daysRemaining, filedAt,
        status: filedAt ? 'filed' : daysRemaining < 0 ? 'overdue' : 'pending', alert,
        tone: daysRemaining <= 3 ? 'urgent' : 'upcoming', message });
    }
  }
  return rows.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.key.localeCompare(b.key));
}
module.exports = { DEFAULT_SETTINGS, STATE_NAMES, kolkataDate, validateSettings, buildFilings };
