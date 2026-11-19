/** Valeur pour <input type="datetime-local"> dans le fuseau du navigateur. */
export function localDateTimeValue(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Valeur pour <input type="date">. */
export function localDateValue(d: Date) {
  return localDateTimeValue(d).slice(0, 10);
}

/** datetime-local (heure locale) → ISO (UTC) pour l'API. */
export function toApiDate(value: string) {
  return new Date(value).toISOString();
}
