/**
 * Native stub for exportSiteMap. Excel export is only available on web.
 */
export async function exportSiteMapToExcel() {
  throw new Error('Excel export is only available in the web version.');
}

export default exportSiteMapToExcel;
