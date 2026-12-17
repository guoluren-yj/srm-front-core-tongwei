/**
 * 接口返回的链接可能不带协议（如 www.xxx.com），
 * 直接作为 href 会被浏览器当作相对路径拼到当前站点下，这里统一补全协议
 */
export const normalizeUrl = (link?: string): string => {
  const url = (link || '').trim();
  if (!url) {
    return '';
  }
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
};
