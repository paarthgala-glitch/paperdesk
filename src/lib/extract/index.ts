// Part B: extraction. Everything the app needs from here is exported below (see CONTRACTS.md, section B).
export { fetchPage } from "./fetch";
export { extractArticle } from "./article";
export { extractPasted, textToResult } from "./paste";
export { pdfToResult, pdfSourceKey } from "./pdf";
export { sanitizeArticle } from "./sanitize";
export { normalizeUrl, sourceKeyForUrl } from "./url";
export { classify, GENRES } from "./classify";
