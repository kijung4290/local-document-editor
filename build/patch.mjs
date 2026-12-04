export function replaceRequired(source, oldText, newText) {
  if (source.split(oldText).length !== 2) throw new Error(`기반 화면에서 변경 지점을 확인하지 못했습니다. ${oldText}`);
  return source.replace(oldText, () => newText);
}
