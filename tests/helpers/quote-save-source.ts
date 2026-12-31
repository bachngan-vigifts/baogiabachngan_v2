// Execute the editor's real linkage check in both isolated saveQuote contexts.
export function quoteSaveSource(source: string) {
  const link = source.indexOf('function linkedManagerOrder(');
  const linkEnd = source.indexOf('\n}', link);
  const start = source.indexOf('let quoteCarePrompt;');
  const end = source.indexOf("qf.addEventListener('submit'", start);
  if (link < 0 || linkEnd <= link || start < 0 || end <= start)
    throw new Error('Cannot locate linkedManagerOrder or saveQuote in trial-ui/app.js');
  return `globalThis.quoteEditVersion ??= 0;
    globalThis.reasonBox ??= ({text,deliveryAddress}) => window.prompt(text,deliveryAddress);
    globalThis.confirmBox ??= message => window.confirm(message);
    globalThis.sapoQuantityToast ??= () => null;
  ` + source.slice(link, linkEnd + 2) + '\n' + source.slice(start, end);
}
