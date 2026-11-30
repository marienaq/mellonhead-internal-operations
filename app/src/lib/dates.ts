const pd = (d: string) => new Date(d + 'T12:00:00');
export const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
export const addDays = (d: string, n: number) => { const x = pd(d); x.setDate(x.getDate() + n); return iso(x); };
export const md = (d: string) => pd(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const wmd = (d: string) => pd(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
export const fmtDate = (d: string) => pd(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
export const weekday = (d: string) => pd(d).toLocaleDateString('en-US', { weekday: 'long' });

/** Today, from the device clock. Statuses move to published once the post date passes. */
export const today = () => iso(new Date());
/** The Monday of the week a date falls in. */
export const mondayOf = (d: string) => addDays(d, -((pd(d).getDay() + 6) % 7));

/** US holidays that land on weekdays she might film. Extend once a year. */
export const HOLIDAYS: Record<string, string> = {
  '2026-11-26': 'Thanksgiving', '2026-11-27': 'the day after Thanksgiving', '2026-12-24': 'Christmas Eve', '2026-12-25': 'Christmas', '2026-12-31': "New Year's Eve",
  '2027-01-01': "New Year's Day", '2027-01-18': 'Martin Luther King Jr. Day', '2027-02-15': "Presidents' Day", '2027-05-31': 'Memorial Day',
  '2027-06-18': 'Juneteenth (observed)', '2027-07-05': 'Independence Day (observed)', '2027-09-06': 'Labor Day', '2027-11-25': 'Thanksgiving',
  '2027-11-26': 'the day after Thanksgiving', '2027-12-24': 'Christmas Eve', '2027-12-31': "New Year's Eve",
};
