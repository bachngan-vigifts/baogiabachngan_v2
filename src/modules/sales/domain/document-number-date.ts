// Custom numbers already used by older documents need not contain a date.
const standardContract = /^(\d{2})-(\d{2,})\/(\d{2})(\d{2})(\d{4})\/HĐKT\/((?:BN|VG|QTV)-[A-Z0-9]+)$/u;

export function contractNumberForSigningDay(number: string, isoDate: string): string | null {
  const match = standardContract.exec(number);
  if (!match) return null;
  const [year, month, day] = isoDate.split('-');
  return month + '-' + match[2] + '/' + day + month + year + '/HĐKT/' + match[6];
}

export function contractPeriod(number: string, entity: string) {
  const match = standardContract.exec(number);
  if (!match) return null;
  const [,month,serial,day,dayMonth,year,buyer] = match;
  const date = year+'-'+month+'-'+day;
  const sequence = Number(serial);
  const utc = new Date(date+'T00:00:00Z');
  if (month !== dayMonth || !buyer?.startsWith(entity+'-') || !sequence || !Number.isSafeInteger(sequence+1) ||
      Number.isNaN(utc.getTime()) || utc.toISOString().slice(0,10) !== date) return null;
  return {year:Number(year),month:Number(month),sequence,date,counterId:'HDKT:'+year+':'+month+':'+entity};
}
