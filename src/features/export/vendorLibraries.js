/**
 * @file Loads the PDF and ZIP libraries the first time an export needs them.
 */
const pending = new Map();

function loadScript(path) {
  if (!pending.has(path)) {
    pending.set(path, new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = path;
      script.onload = resolve;
      script.onerror = () => {
        pending.delete(path);
        script.remove();
        reject(new Error('A part of the app could not be loaded. Check the connection and try again.'));
      };
      document.head.append(script);
    }));
  }
  return pending.get(path);
}

export async function loadJsPdf() {
  if (!globalThis.jspdf?.jsPDF) await loadScript('vendor/jspdf/jspdf.umd.min.js');
  return globalThis.jspdf.jsPDF;
}

export async function loadJsZip() {
  if (!globalThis.JSZip) await loadScript('vendor/jszip/jszip.min.js');
  return globalThis.JSZip;
}
