const getTimeZone = (gym) => gym.timezone || "Asia/Kolkata";

const getLocalDate = (date, timeZone) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
};

const dateFromString = (value) => new Date(`${value}T00:00:00.000Z`);

const addCalendarDays = (value, amount) => {
  const date = dateFromString(value);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
};

const localMidnightAsUtc = (value, timeZone) => {
  const [year, month, day] = value.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day);
  let candidate = target;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(candidate));
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const renderedAsUtc = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second)
    );
    candidate += target - renderedAsUtc;
  }

  return new Date(candidate);
};

const localDayEndAsUtc = (value, timeZone) =>
  new Date(localMidnightAsUtc(addCalendarDays(value, 1), timeZone).getTime() - 1);

const countCalendarDays = (from, to) => {
  if (!from || !to || from > to) return 0;
  return Math.floor((dateFromString(to) - dateFromString(from)) / 86400000) + 1;
};

const eligibleStart = (member, timeZone, fromDate) => {
  const joinedOn = getLocalDate(member.joiningDate, timeZone);
  return joinedOn > fromDate ? joinedOn : fromDate;
};

module.exports = {
  addCalendarDays,
  countCalendarDays,
  dateFromString,
  eligibleStart,
  getLocalDate,
  getTimeZone,
  localDayEndAsUtc,
  localMidnightAsUtc,
};
