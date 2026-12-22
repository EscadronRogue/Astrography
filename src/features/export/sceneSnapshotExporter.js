/**
 * @file Saves what a map shows as a high-resolution PNG or PDF.
 */
import * as THREE from '../../vendor/three.js';
import { blobToDataUrl, canvasToBlob, downloadBlob, downloadCanvasAsPng } from './downloadUtils.js';
import { getSnapshotSize, getTiles } from './exportSizing.js';
import { loadJsPdf } from './vendorLibraries.js';

/** Width of a PDF page, the long side of an A4 sheet. */
const PDF_WIDTH_MM = 297;
const PDF_IMAGE_QUALITY = 0.95;

/** Draws the map with its names, legend and selection ring onto a new canvas. */
export function renderSnapshot(map) {
  const size = getSnapshotSize(map.size, { isTouchDevice: globalThis.matchMedia?.('(pointer: coarse)').matches });
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The picture is too large for this device.');

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
  try {
    renderer.setClearColor(map.renderer.getClearColor(new THREE.Color()), 1);
    renderer.outputEncoding = map.renderer.outputEncoding;
    const camera = map.camera.clone();
    getTiles(size).forEach(({ x, y, width, height }) => {
      // Sizes given in screen pixels, such as line widths, grow along with the picture.
      // The small extra keeps rounding from cutting off the last pixel.
      renderer.setDrawingBufferSize((width + 0.01) / size.scale, (height + 0.01) / size.scale, size.scale);
      camera.setViewOffset(size.width, size.height, x, y, width, height);
      renderer.render(map.scene, camera);
      context.drawImage(renderer.domElement, x, y);
    });
    map.drawOverlay(context, map.camera, map.size.width, map.size.height, size.scale, { isExport: true });
    return canvas;
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
    // The next frame on screen has to place the names for the screen again.
    map.requestRender();
  }
}

export async function exportMapPicture(map, format, fileName) {
  const canvas = renderSnapshot(map);
  if (format === 'png') {
    await downloadCanvasAsPng(canvas, `${fileName}.png`);
    return;
  }
  const JsPdf = await loadJsPdf();
  const pageHeight = PDF_WIDTH_MM * canvas.height / canvas.width;
  const pdf = new JsPdf({
    orientation: pageHeight <= PDF_WIDTH_MM ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [PDF_WIDTH_MM, pageHeight]
  });
  const image = await blobToDataUrl(await canvasToBlob(canvas, 'image/jpeg', PDF_IMAGE_QUALITY));
  pdf.addImage(image, 'JPEG', 0, 0, PDF_WIDTH_MM, pageHeight);
  downloadBlob(pdf.output('blob'), `${fileName}.pdf`);
}
