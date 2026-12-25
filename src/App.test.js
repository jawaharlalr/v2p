import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import Footer from './components/Footer';
import Layout from './components/Layout';
import {
  autoOrientMeshForPrint,
  buildBoxMeshPositions,
  buildBrowserSliceResult,
  calculateLiveFirestorePricing,
  calculateQuotePricing,
  formatCurrency,
  parse3DModelFile,
} from './utils/quotePricing';
import {
  deleteUploadedFileLocally,
  getUploadedFileLocally,
  saveUploadedFileLocally,
} from './utils/fileCache';
import { ORDER_STAGES } from './data/catalog';
import {
  clearLocalQuoteHistory,
  getLocalQuoteHistory,
  saveQuoteHistoryLocally,
} from './utils/quoteHistory';
import {
  ConfigContext,
  ConfigProvider,
  normalizeColors,
  normalizeInfillOptions,
  normalizeLayerHeights,
  normalizeMaterials,
  normalizeStorefront,
  normalizeTechnologies,
} from './context/ConfigContext';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import Quote, { resolveLiveHourlyRate } from './pages/Quote';

beforeEach(() => {
  window.history.pushState({}, '', '/');
});

test('renders Vision2Print hero headline, logo, workshop image, and upload CAD CTA without removed blocks', async () => {
  render(<App />);
  expect(
    await screen.findByRole('heading', {
      level: 1,
      name: /Precision 3D Printing for Prototypes & Batch Parts/i,
    })
  ).toBeInTheDocument();
  const brandLogos = screen.getAllByAltText(/Vision2Print/i);
  expect(brandLogos.length).toBeGreaterThanOrEqual(1);
  brandLogos.forEach((img) => {
    expect(img).toHaveAttribute('src', '/logo.png');
  });
  expect(
    screen.getAllByText(/Turning your vision into physical products\./i).length
  ).toBeGreaterThanOrEqual(1);
  expect(screen.getByRole('heading', { level: 2, name: /How Vision2Print Works/i })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Upload 3D Model & Quote/i })).toBeInTheDocument();
  expect(
    screen.getByRole('img', { name: /Industrial desktop 3D printer/i })
  ).toBeInTheDocument();
  expect(screen.queryByText(/Sample Job Sheet/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/On-Demand 3D Printing Workshop/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/12,000\+/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/Maya Krishnan/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/SLA Resin Tolerance/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/FDM Polymer Tolerance/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/Rush Dispatch Window/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/Materials & Tech/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/Max Build Volume/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/300 × 300 × 350 mm/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/Lead Time/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/2–3 Days/i)).not.toBeInTheDocument();

  // Split into Technology We Use (FDM) and Materials Available (PLA, PETG, TPU only, no per-card Quote buttons)
  expect(screen.getByRole('heading', { level: 2, name: /Technology We Use/i })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 3, name: /Fused Deposition Modeling/i })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: /Materials Available/i })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 3, name: 'PLA' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 3, name: 'PETG' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 3, name: 'TPU' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { level: 3, name: 'ABS' })).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { level: 3, name: 'Tough Resin' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Quote PLA/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Quote PETG/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Quote TPU/i })).not.toBeInTheDocument();

  // Desktop nav & mobile bottom nav show Orders instead of Production Status
  const primaryNav = screen.getByRole('navigation', { name: /Primary Navigation/i });
  const primaryLabels = Array.from(primaryNav.querySelectorAll('a')).map((a) => a.textContent.trim());
  expect(primaryLabels).toEqual(['Home', 'Instant Quote', 'Orders']);
  const mobileNav = screen.getByRole('navigation', { name: /Mobile Bottom Navigation/i });
  const navLabels = Array.from(mobileNav.querySelectorAll('a')).map((a) => a.textContent.trim());
  expect(navLabels).toEqual(['Home', 'Quote', 'Orders', 'Account']);
  expect(screen.queryByRole('link', { name: /Production Status/i })).not.toBeInTheDocument();

  // Sticky header assembly (top contact bar + navbar) + Home-only footer with contact & social details
  const stickyWrapper = document.querySelector('.sticky.top-0');
  expect(stickyWrapper).toBeInTheDocument();
  const contactBar = screen.getByRole('region', { name: /Contact Bar/i });
  expect(within(contactBar).getByRole('link', { name: /Chat on WhatsApp/i })).toHaveAttribute(
    'href',
    expect.stringContaining('https://wa.me/919159312491?text=')
  );
  expect(within(contactBar).getByRole('link', { name: /Visit Vision2Print Instagram/i })).toHaveAttribute(
    'href',
    'https://www.instagram.com/vision2print_3d?utm_source=qr&lqvp=MXZjZXJldnlsY2ZjbA%3D%3D#'
  );
  expect(within(contactBar).getByRole('link', { name: /Call Workshop/i })).toHaveAttribute(
    'href',
    'tel:+919159312491'
  );
  expect(contactBar.textContent).toContain('|');

  const footer = document.querySelector('footer');
  expect(footer).toBeInTheDocument();
  expect(within(footer).getByRole('link', { name: /Call \+91 91593 12491/i })).toHaveAttribute(
    'href',
    'tel:+919159312491'
  );
  expect(within(footer).getByRole('link', { name: /WhatsApp/i })).toHaveAttribute(
    'href',
    expect.stringContaining('https://wa.me/919159312491?text=')
  );
  expect(within(footer).getByRole('link', { name: /Instagram/i })).toHaveAttribute(
    'href',
    'https://www.instagram.com/vision2print_3d?utm_source=qr&lqvp=MXZjZXJldnlsY2ZjbA%3D%3D#'
  );
  expect(within(footer).getByText(/@vision2print_3d/i)).toBeInTheDocument();
});

test('Quote page uploads 3D file, runs Creality Print workflow, opens 3D inspector & breakdown', async () => {
  let sliceCallCount = 0;
  let lastQty = 1;
  const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (url, opts) => {
    const u = String(url);
    if (u.endsWith('/api/v1/analyze')) {
      return {
        ok: true,
        json: async () => ({
          uploadId: 'up-test-1',
          originalSha256: 'abc123',
          geometry: {
            fileName: 'servo_mount.stl',
            fileFormat: 'stl',
            fileSizeBytes: 512,
            parseMethod: 'ascii-stl',
            triangleCount: 12,
            originalDimensions: { xMm: 40, yMm: 30, zMm: 25 },
            volumeCm3: 15.2,
            surfaceAreaCm2: 52.0,
            topology: { boundaryEdges: 0, nonManifoldEdges: 0, watertight: true },
            wallThickness: { minWallThicknessMm: 2.0 },
          },
          unitAmbiguity: { ambiguous: false, suggestedUnits: [] },
          safety: { status: 'printable', canPrint: true, requiresManualReview: false, fatalBlockers: [], warnings: [] },
          orientations: {
            recommended: {
              id: 'cand_1',
              label: 'Recommended',
              dimensions: { xMm: 40, yMm: 30, zMm: 25 },
              fitsBuildVolume: true,
              rotationMatrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
              reasonSummary: 'Broad bed contact (12.0 cm²), minimal overhangs.',
            },
          },
          stagesCompleted: [{ stageIndex: 6, totalStages: 14, stageName: 'Analyzing print orientations' }],
        }),
      };
    }
    if (u.endsWith('/api/v1/slice-jobs')) {
      sliceCallCount += 1;
      const body = JSON.parse(opts?.body || '{}');
      lastQty = body.quantity || 1;
      return { ok: true, json: async () => ({ jobId: `job-${sliceCallCount}`, deduplicated: false }) };
    }
    if (u.includes('/api/v1/slice-jobs/')) {
      const matCost = Math.round(28.5 * lastQty * 100) / 100;
      const machCost = Math.round(14.0 * lastQty * 100) / 100;
      const total = Math.round((matCost + machCost) * 100) / 100;
      return {
        ok: true,
        json: async () => ({
          jobId: `job-${sliceCallCount}`,
          status: 'completed',
          currentStage: 'Quotation ready',
          stageIndex: 14,
          totalStages: 14,
          stageHistory: [{ stageIndex: 14, totalStages: 14, stageName: 'Quotation ready' }],
          result: {
            jobId: `job-${sliceCallCount}`,
            uploadId: 'up-test-1',
            originalFileName: 'servo_mount.stl',
            originalFileFormat: 'stl',
            printable: true,
            printer: { name: 'Creality Ender-3 V3 SE', buildVolumeMm: { x: 220, y: 220, z: 250 } },
            appliedConfig: { supportsEnabled: true },
            geometry: {
              fileName: 'servo_mount.stl',
              fileFormat: 'stl',
              fileSizeBytes: 512,
              parseMethod: 'ascii-stl',
              triangleCount: 12,
              originalDimensions: { xMm: 40, yMm: 30, zMm: 25 },
              volumeCm3: 15.2,
              surfaceAreaCm2: 52.0,
              topology: { boundaryEdges: 0, nonManifoldEdges: 0, watertight: true },
              wallThickness: { minWallThicknessMm: 2.0 },
            },
            unitAmbiguity: { ambiguous: false, suggestedUnits: [] },
            orientation: {
              selectedPreset: 'recommended',
              selected: {
                id: 'cand_1',
                label: 'Recommended',
                dimensions: { xMm: 40, yMm: 30, zMm: 25 },
                fitsBuildVolume: true,
                rotationMatrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
                reasonSummary: 'Broad bed contact (12.0 cm²), minimal overhangs.',
              },
              presets: {
                recommended: { preset: 'recommended', label: 'Recommended', dimensions: { xMm: 40, yMm: 30, zMm: 25 }, singleUnitSlice: { estimatedPrintTimeSeconds: 900, totalFilamentGrams: 11.4, supportWeightGrams: 1.2, totalLayerCount: 125 } },
                max_strength: { preset: 'max_strength', label: 'Maximum Strength', dimensions: { xMm: 40, yMm: 30, zMm: 25 } },
                best_surface: { preset: 'best_surface', label: 'Best Surface', dimensions: { xMm: 40, yMm: 30, zMm: 25 } },
                original: { preset: 'original', label: 'Original', dimensions: { xMm: 40, yMm: 30, zMm: 25 } },
              },
            },
            safety: { status: 'printable', canPrint: true, requiresManualReview: false, fatalBlockers: [], warnings: [] },
            slicing: {
              estimatedPrintTimeSeconds: 900 * lastQty,
              estimatedPrintTimeLabel: `${15 * lastQty}m`,
              totalFilamentGrams: Math.round(11.4 * lastQty * 10) / 10,
              perUnitFilamentGrams: 11.4,
              supportWeightGrams: Math.round(1.2 * lastQty * 10) / 10,
              filamentLengthMeters: Math.round(3.82 * lastQty * 100) / 100,
              totalLayerCount: 125,
              requiredPlates: 1,
              partsPerPlate: 8,
              gcodeRelativePath: `cache/test/plate_1.gcode`,
              gcodeSha256: 'deadbeef',
              profileVersions: { slicer: 'Creality_Print V7.3.3.6461' },
              timeNotice: 'Slicer-estimated printing time from generated toolpaths. Actual physical print duration may differ slightly due to heat-up stabilization and bed calibration.',
            },
            pricing: {
              pricingAvailable: true,
              currency: 'INR',
              materialCost: matCost,
              machineCost: machCost,
              unitPrice: Math.round((total / lastQty) * 100) / 100,
              totalPrice: total,
            },
            quotationToken: { payload: { totalPrice: total }, signature: 'sig-123' },
          },
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({ detail: 'Not found' }) };
  });

  try {
    window.history.pushState({}, '', '/quote?material=PLA');
    render(<App />);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /Upload 3D Model & Configure Part Specifications/i,
      })
    ).toBeInTheDocument();
    expect(document.querySelector('footer')).not.toBeInTheDocument();

    // No manual dimensions, no weight input, and no download button anywhere
    expect(screen.queryByLabelText(/Length/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Width/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Height \(mm\)/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Weight/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /download/i })).not.toBeInTheDocument();

    const asciiStl = `solid bracket
facet normal 0 0 1
  outer loop
    vertex 0 0 0
    vertex 40 0 0
    vertex 0 30 0
  endloop
endfacet
endsolid bracket`;
    const file = new File([asciiStl], 'servo_mount.stl', { type: 'model/stl' });
    const fileInput = document.getElementById('model-file-upload');
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('servo_mount.stl')).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(screen.getByText('125 L · 1 plate(s)')).toBeInTheDocument();
    });

    expect(screen.getByText('S.No 1')).toBeInTheDocument();
    expect(screen.getByText('Weight of Part')).toBeInTheDocument();
    expect(screen.getByText('11.4 g')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /download/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Creality Ender-3 V3 SE/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/0\.4 mm · 1\.75 mm/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Creality Print/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Orig:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/faces/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/non-manifold/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/cm³/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Min wall/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Printability & Quality Advisories/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Apply Recommended Settings/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Flagged for manual engineer review/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Support Material/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Total Filament/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/3\.82 m/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Slicer-estimated printing time from generated toolpaths/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Uploading model/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Step \d+\/\d+/i)).not.toBeInTheDocument();

    const techSelect = screen.getByLabelText('Technology');
    const matSelect = screen.getByLabelText('Material');
    expect(Array.from(techSelect.options).map((o) => o.value)).toEqual(['FDM']);
    expect(Array.from(matSelect.options).map((o) => o.value)).toEqual(['PLA', 'PETG', 'TPU']);
    expect(screen.getByLabelText('Layer Height')).toBeInTheDocument();
    expect(screen.getByLabelText('Infill')).toBeInTheDocument();
    expect(screen.queryByLabelText('Print Quality')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Infill Pattern')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Intended Application')).not.toBeInTheDocument();
    expect(screen.queryByText(/Orientation & Intended Use/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Recommended \(Balanced\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Maximum Strength/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Best Surface Quality/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Original Orientation/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Advanced Options/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Scale')).not.toBeInTheDocument();

    // Changing color does NOT re-trigger backend slice
    const callsBeforeColor = sliceCallCount;
    fireEvent.change(screen.getByLabelText('Filament Color'), { target: { value: 'cobalt-blue' } });
    expect(sliceCallCount).toBe(callsBeforeColor);

    // Open View in 3D modal and inspect Print vs Original orientation toggle
    fireEvent.click(screen.getByRole('button', { name: /View in 3D/i }));
    expect(
      screen.getByRole('dialog', { name: /3D Model Inspector for servo_mount\.stl/i })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Broad bed contact/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Drag to rotate 360/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Print Orientation/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Original Upload/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Close 3D Inspector/i }));
    expect(screen.queryByRole('button', { name: /Print Layer Preview/i })).not.toBeInTheDocument();

    // Open (i) breakdown dialog showing Material + Print Time only
    fireEvent.click(screen.getByRole('button', { name: /Unit price breakdown/i }));
    expect(screen.getByText(/Material Cost|Material \(/i)).toBeInTheDocument();
    expect(screen.getByText(/Print Time \(/i)).toBeInTheDocument();

    // Quantity triggers fresh batch slice
    const qtyInput = screen.getByLabelText(/Quantity for servo_mount\.stl/i);
    fireEvent.change(qtyInput, { target: { value: '3' } });
    await waitFor(() => {
      expect(sliceCallCount).toBeGreaterThan(callsBeforeColor);
    });

    // Delete removes part cleanly
    fireEvent.click(screen.getByRole('button', { name: /Remove servo_mount\.stl/i }));
    expect(screen.queryByText('servo_mount.stl')).not.toBeInTheDocument();
  } finally {
    fetchSpy.mockRestore();
  }
});

test('redirects unauthenticated users from protected /cart route to /login', async () => {
  window.history.pushState({}, '', '/cart');
  render(<App />);

  expect(
    await screen.findByRole('button', { name: /Continue with Google/i })
  ).toBeInTheDocument();
  expect(screen.queryByText(/Sign in to Vision2Print/i)).not.toBeInTheDocument();
  expect(
    screen.queryByText(/Access your saved print quotes, cart, and production status\./i)
  ).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Back to Home/i })).toHaveAttribute('href', '/');
  expect(screen.queryByRole('navigation', { name: /Primary Navigation/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: /Mobile Bottom Navigation/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: /Contact Bar/i })).not.toBeInTheDocument();
  expect(document.querySelector('footer')).not.toBeInTheDocument();
  const loginLogos = screen.getAllByAltText(/Vision2Print — Turning your vision into physical products\./i);
  expect(loginLogos.length).toBeGreaterThanOrEqual(1);
  loginLogos.forEach((img) => {
    expect(img).toHaveAttribute('src', '/logo.png');
  });
});

test('₹ pricing breakdown sums cleanly and parses STL triangles', async () => {
  const quote = calculateQuotePricing({
    volumeCm3: 15,
    dimensions: { lengthMm: 40, widthMm: 30, heightMm: 25 },
    technologyId: 'FDM',
    materialId: 'PLA',
    infill: 20,
    layerHeight: '0.2',
    scalePercent: 100,
    wallLoops: 2,
    autoSupports: true,
    quantity: 4,
  });

  expect(quote.materialCost + quote.machineCost).toBe(quote.unitPrice);
  expect(quote.unitPrice * 4).toBe(quote.totalPrice);
  expect(formatCurrency(quote.unitPrice)).toMatch(/^₹/);
  expect(formatCurrency(null)).toBe('Unavailable');

  const parsed = await parse3DModelFile(
    new File(['solid p\nvertex 0 0 0\nvertex 50 0 0\nvertex 0 40 20\nendsolid p'], 'part.stl')
  );
  expect(parsed.meshPositions.length).toBeGreaterThanOrEqual(9);
  // Tilted single triangle is auto-oriented flat onto the build plate (height = 1mm)
  expect(parsed.dimensions.heightMm).toBe(1);
  expect(Math.max(parsed.dimensions.lengthMm, parsed.dimensions.widthMm)).toBe(50);

  // Tall slender CAD block (15x80x20) gets laid flat on its broad 80x20 face (height = 15mm) for strength & stability
  const tallPositions = buildBoxMeshPositions(15, 80, 20);
  const oriented = autoOrientMeshForPrint(tallPositions);
  expect(oriented.dimensions.heightMm).toBe(15);
  expect(oriented.dimensions.lengthMm * oriented.dimensions.widthMm).toBe(1600);
});

test('caches uploaded 3D model file in its original format until order placement', async () => {
  const sampleObj = new File(['v 0 0 0\nv 10 0 0\nv 0 10 0\n'], 'housing.obj', {
    type: 'model/obj',
  });
  await saveUploadedFileLocally('file-test-1', sampleObj);

  const fetched = await getUploadedFileLocally('file-test-1');
  expect(fetched).not.toBeNull();
  expect(fetched.name).toBe('housing.obj');
  expect(fetched.type).toBe('model/obj');

  await deleteUploadedFileLocally('file-test-1');
  expect(await getUploadedFileLocally('file-test-1')).toBeNull();
});

test('Quote page rejects STEP/STP files and Retry Slicing recovers from initial /analyze network failure', async () => {
  let analyzeAttempts = 0;
  const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
    const u = String(url);
    if (u.endsWith('/api/v1/analyze')) {
      analyzeAttempts += 1;
      if (analyzeAttempts === 1) {
        throw new TypeError('Failed to fetch');
      }
      return {
        ok: true,
        json: async () => ({
          uploadId: 'up-retry-1',
          originalSha256: 'retryhash',
          geometry: {
            fileName: 'housing.stl',
            fileFormat: 'stl',
            fileSizeBytes: 1024,
            parseMethod: 'ascii-stl',
            triangleCount: 12,
            originalDimensions: { xMm: 20, yMm: 20, zMm: 20 },
            volumeCm3: 8.0,
            surfaceAreaCm2: 24.0,
            topology: { boundaryEdges: 0, nonManifoldEdges: 0, watertight: true },
            wallThickness: { minWallThicknessMm: 20.0 },
          },
          unitAmbiguity: { ambiguous: false, suggestedUnits: [], detectedUnit: 'millimeter' },
          safety: { status: 'printable', canPrint: true, requiresManualReview: false, fatalBlockers: [], warnings: [] },
          orientations: {
            recommended: {
              id: 'cand_1',
              label: 'Recommended',
              dimensions: { xMm: 20, yMm: 20, zMm: 20 },
              fitsBuildVolume: true,
              rotationMatrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
              reasonSummary: 'Flat base contact.',
            },
          },
          stagesCompleted: [{ stageIndex: 6, totalStages: 14, stageName: 'Analyzing print orientations' }],
        }),
      };
    }
    if (u.endsWith('/api/v1/slice-jobs')) {
      return { ok: true, json: async () => ({ jobId: 'job-retry-1', deduplicated: false }) };
    }
    if (u.includes('/api/v1/slice-jobs/')) {
      return {
        ok: true,
        json: async () => ({
          jobId: 'job-retry-1',
          status: 'completed',
          currentStage: 'Quotation ready',
          stageIndex: 14,
          totalStages: 14,
          stageHistory: [{ stageIndex: 14, totalStages: 14, stageName: 'Quotation ready' }],
          result: {
            jobId: 'job-retry-1',
            uploadId: 'up-retry-1',
            originalFileName: 'housing.stl',
            originalFileFormat: 'stl',
            printable: true,
            printer: { name: 'Creality Ender-3 V3 SE', buildVolumeMm: { x: 220, y: 220, z: 250 } },
            appliedConfig: { supportsEnabled: false },
            geometry: {
              fileName: 'housing.stl',
              fileFormat: 'stl',
              fileSizeBytes: 1024,
              parseMethod: 'ascii-stl',
              triangleCount: 12,
              originalDimensions: { xMm: 20, yMm: 20, zMm: 20 },
              volumeCm3: 8.0,
              surfaceAreaCm2: 24.0,
              topology: { boundaryEdges: 0, nonManifoldEdges: 0, watertight: true },
              wallThickness: { minWallThicknessMm: 20.0 },
            },
            unitAmbiguity: { ambiguous: false, suggestedUnits: [], detectedUnit: 'millimeter' },
            orientation: {
              selectedPreset: 'recommended',
              selected: {
                id: 'cand_1',
                label: 'Recommended',
                dimensions: { xMm: 20, yMm: 20, zMm: 20 },
                fitsBuildVolume: true,
                rotationMatrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
                reasonSummary: 'Flat base contact.',
              },
            },
            safety: { status: 'printable', canPrint: true, requiresManualReview: false, fatalBlockers: [], warnings: [] },
            slicing: {
              estimatedPrintTimeSeconds: 827,
              estimatedPrintTimeLabel: '13m 47s',
              totalFilamentGrams: 3.79,
              perUnitFilamentGrams: 3.79,
              supportWeightGrams: 0,
              filamentLengthMeters: 1.27,
              totalLayerCount: 100,
              requiredPlates: 1,
              partsPerPlate: 1,
              gcodeRelativePath: 'cache/retry/plate_1.gcode',
              gcodeSha256: 'retrygcode',
              timeNotice: 'Estimated from toolpaths.',
            },
            pricing: { pricingAvailable: false, currency: 'INR', materialCost: null, machineCost: null, unitPrice: null, totalPrice: null },
            quotationToken: null,
          },
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({ detail: 'Not found' }) };
  });

  try {
    window.history.pushState({}, '', '/quote');
    render(<App />);

    const fileInput = await waitFor(() => document.getElementById('model-file-upload'));
    expect(fileInput.getAttribute('accept')).toBe('.stl,.obj,.3mf');

    const stepFile = new File(['ISO-10303-21;\nEND-ISO-10303-21;'], 'housing.step', {
      type: 'model/step',
    });
    fireEvent.change(fileInput, { target: { files: [stepFile] } });
    expect(await screen.findByText(/Unsupported format \(housing\.step\)\. Upload \.STL, \.OBJ, or \.3MF files\./i)).toBeInTheDocument();

    const stpFile = new File(['ISO-10303-21;\nEND-ISO-10303-21;'], 'housing.stp', {
      type: 'model/step',
    });
    fireEvent.change(fileInput, { target: { files: [stpFile] } });
    expect(await screen.findByText(/Unsupported format \(housing\.stp\)\. Upload \.STL, \.OBJ, or \.3MF files\./i)).toBeInTheDocument();

    const stlFile = new File(['solid b\nvertex 0 0 0\nvertex 20 0 0\nvertex 0 20 0\nendsolid b'], 'housing.stl', {
      type: 'model/stl',
    });
    fireEvent.change(fileInput, { target: { files: [stlFile] } });

    expect(await screen.findByText(/Slicing unavailable/i)).toBeInTheDocument();
    expect(screen.getByText(/Cannot connect to the backend slicing service/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Retry Slicing/i }));

    expect((await screen.findAllByText('Loading')).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Processing|Calculating/i)).not.toBeInTheDocument();
    expect(document.querySelectorAll('.skeleton-shimmer, .skeleton-bar').length).toBeGreaterThan(0);
    expect(screen.queryByText('Pricing Unavailable')).not.toBeInTheDocument();
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('100 L · 1 plate(s)')).toBeInTheDocument();
    });
    expect(screen.getByText('Weight of Part')).toBeInTheDocument();
    expect(screen.getByText('3.79 g')).toBeInTheDocument();
    expect(screen.queryByText(/Total Filament/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Support Material/i)).not.toBeInTheDocument();
    expect(analyzeAttempts).toBe(2);
  } finally {
    fetchSpy.mockRestore();
  }
});

test('order progress defines Order Placed, Printing, Packed, Delivered without descriptions', () => {
  expect(ORDER_STAGES.map((s) => s.label)).toEqual([
    'Order Placed',
    'Printing',
    'Packed',
    'Delivered',
  ]);
  ORDER_STAGES.forEach((s) => {
    expect(s.description).toBeUndefined();
  });
});

test('stores quote history in localStorage instead of Firestore', () => {
  clearLocalQuoteHistory();
  saveQuoteHistoryLocally('user-1', {
    jobId: 'job-local-1',
    fileName: 'bracket.stl',
    material: 'PLA',
    totalPrice: 45,
  });
  saveQuoteHistoryLocally('user-1', {
    jobId: 'job-local-1',
    fileName: 'bracket.stl',
    material: 'PLA',
    totalPrice: 50,
  });
  saveQuoteHistoryLocally('user-2', {
    jobId: 'job-local-2',
    fileName: 'cover.stl',
    material: 'PETG',
    totalPrice: 90,
  });

  const user1Quotes = getLocalQuoteHistory('user-1');
  expect(user1Quotes).toHaveLength(1);
  expect(user1Quotes[0].fileName).toBe('bracket.stl');
  expect(user1Quotes[0].totalPrice).toBe(50);
  expect(getLocalQuoteHistory()).toHaveLength(2);

  clearLocalQuoteHistory('user-1');
  expect(getLocalQuoteHistory('user-1')).toHaveLength(0);
  expect(getLocalQuoteHistory('user-2')).toHaveLength(1);
  clearLocalQuoteHistory();
});

test('Quote breakdown displays active otherCharges alongside Material and Machine costs', async () => {
  const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
    const u = String(url);
    if (u.endsWith('/api/v1/analyze')) {
      return {
        ok: true,
        json: async () => ({
          uploadId: 'up-chg-1',
          originalSha256: 'hashchg',
          geometry: {
            fileName: 'case.stl',
            fileFormat: 'stl',
            fileSizeBytes: 512,
            parseMethod: 'ascii-stl',
            triangleCount: 12,
            originalDimensions: { xMm: 30, yMm: 30, zMm: 20 },
            volumeCm3: 10,
            surfaceAreaCm2: 40,
            topology: { boundaryEdges: 0, nonManifoldEdges: 0, watertight: true },
            wallThickness: { minWallThicknessMm: 2.0 },
          },
          unitAmbiguity: { ambiguous: false, suggestedUnits: [] },
          safety: { status: 'printable', canPrint: true, requiresManualReview: false, fatalBlockers: [], warnings: [] },
          orientations: {
            recommended: {
              id: 'cand_1',
              label: 'Recommended',
              dimensions: { xMm: 30, yMm: 30, zMm: 20 },
              fitsBuildVolume: true,
              rotationMatrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
              reasonSummary: 'Flat base.',
            },
          },
          stagesCompleted: [{ stageIndex: 6, totalStages: 14, stageName: 'Analyzing print orientations' }],
        }),
      };
    }
    if (u.endsWith('/api/v1/slice-jobs')) {
      return { ok: true, json: async () => ({ jobId: 'job-chg-1', deduplicated: false }) };
    }
    if (u.includes('/api/v1/slice-jobs/')) {
      return {
        ok: true,
        json: async () => ({
          jobId: 'job-chg-1',
          status: 'completed',
          currentStage: 'Quotation ready',
          stageIndex: 14,
          totalStages: 14,
          stageHistory: [{ stageIndex: 14, totalStages: 14, stageName: 'Quotation ready' }],
          result: {
            jobId: 'job-chg-1',
            uploadId: 'up-chg-1',
            originalFileName: 'case.stl',
            originalFileFormat: 'stl',
            printable: true,
            printer: { name: 'Creality Ender-3 V3 SE', buildVolumeMm: { x: 220, y: 220, z: 250 } },
            appliedConfig: { supportsEnabled: false },
            geometry: {
              fileName: 'case.stl',
              fileFormat: 'stl',
              fileSizeBytes: 512,
              parseMethod: 'ascii-stl',
              triangleCount: 12,
              originalDimensions: { xMm: 30, yMm: 30, zMm: 20 },
              volumeCm3: 10,
              surfaceAreaCm2: 40,
              topology: { boundaryEdges: 0, nonManifoldEdges: 0, watertight: true },
              wallThickness: { minWallThicknessMm: 2.0 },
            },
            unitAmbiguity: { ambiguous: false, suggestedUnits: [] },
            orientation: {
              selectedPreset: 'recommended',
              selected: {
                id: 'cand_1',
                label: 'Recommended',
                dimensions: { xMm: 30, yMm: 30, zMm: 20 },
                fitsBuildVolume: true,
                rotationMatrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
                reasonSummary: 'Flat base.',
              },
            },
            safety: { status: 'printable', canPrint: true, requiresManualReview: false, fatalBlockers: [], warnings: [] },
            slicing: {
              estimatedPrintTimeSeconds: 1800,
              estimatedPrintTimeLabel: '30m',
              totalFilamentGrams: 10,
              perUnitFilamentGrams: 10,
              supportWeightGrams: 0,
              filamentLengthMeters: 3.3,
              totalLayerCount: 100,
              requiredPlates: 1,
              partsPerPlate: 1,
              gcodeRelativePath: 'cache/chg/plate_1.gcode',
              gcodeSha256: 'chgsha',
            },
            pricing: {
              pricingAvailable: true,
              currency: 'INR',
              materialCost: 20,
              machineCost: 30,
              materialRatePerGramInr: 2,
              machineHourlyRateInr: 60,
              otherCharges: [
                { id: 'chg-1', title: 'Packaging & Handling', amountInr: 25, active: true },
                { id: 'chg-2', title: 'Labour', amountInr: 15, active: true },
              ],
              otherChargesTotal: 40,
              unitPrice: 90,
              totalPrice: 90,
            },
            quotationToken: { payload: { totalPrice: 90 }, signature: 'sig-chg' },
          },
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({ detail: 'Not found' }) };
  });

  try {
    window.history.pushState({}, '', '/quote');
    render(<App />);

    const fileInput = await waitFor(() => document.getElementById('model-file-upload'));
    const stlFile = new File(['solid c\nvertex 0 0 0\nvertex 30 0 0\nvertex 0 30 0\nendsolid c'], 'case.stl', {
      type: 'model/stl',
    });
    fireEvent.change(fileInput, { target: { files: [stlFile] } });

    await waitFor(() => {
      expect(screen.getByText('100 L · 1 plate(s)')).toBeInTheDocument();
    });

    expect(screen.getByText('Estimation')).toBeInTheDocument();
    expect(screen.queryByText(/Slicing & Print Estimate/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Slicer Est\. Time/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Unit price breakdown/i }));
    expect(screen.getByText(/Material \(10 g × ₹2\/g\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Print Time \(30m × ₹60\/hr\)/i)).toBeInTheDocument();
    expect(screen.getByText('Other Charges')).toBeInTheDocument();
    expect(screen.getByText('₹40')).toBeInTheDocument();
    expect(screen.queryByText('Packaging & Handling')).not.toBeInTheDocument();
    expect(screen.queryByText('Labour')).not.toBeInTheDocument();
  } finally {
    fetchSpy.mockRestore();
  }
});

test('ConfigContext normalizers filter inactive items, preserve color order/borders, and format storefront links', () => {
  const sf = normalizeStorefront({
    phoneDisplay: '98765 43210',
    whatsappNumber: '91-98765-43210',
    whatsappMessage: 'Hello Admin!',
    instagramUrl: 'https://www.instagram.com/custom_3d/',
    email: 'hello@vision2print.in',
    address: '18 Main Road, Chennai',
  });
  expect(sf.telUrl).toBe('tel:+919876543210');
  expect(sf.whatsappUrl).toBe('https://wa.me/919876543210?text=Hello%20Admin!');
  expect(sf.instagramUrl).toBe('https://www.instagram.com/custom_3d/');
  expect(sf.email).toBe('hello@vision2print.in');
  expect(sf.mailtoUrl).toBe('mailto:hello@vision2print.in');
  expect(sf.address).toBe('18 Main Road, Chennai');
  expect(normalizeStorefront({ whatsappNumber: '9159312491', whatsappMessage: 'Hi' }).whatsappUrl).toBe(
    'https://wa.me/919159312491?text=Hi'
  );
  expect(sf.deliveryEnabled).toBe(false);
  expect(normalizeStorefront({ deliveryEnabled: true }).deliveryEnabled).toBe(true);

  const techs = normalizeTechnologies([
    { id: 'FDM', name: 'FDM', fullName: 'Fused Deposition Modeling', description: 'Desc', active: true },
    { id: 'SLA', name: 'SLA', fullName: 'Stereolithography', active: false },
  ]);
  expect(techs.map((t) => t.id)).toEqual(['FDM']);
  expect(techs[0].summary).toBe('Desc');

  const mats = normalizeMaterials([
    { id: 'PLA', name: 'PLA', fullName: 'Polylactic Acid', technology: 'FDM', description: 'Easy print', active: true },
    { id: 'ABS', name: 'ABS', fullName: 'ABS', technology: 'FDM', active: false },
  ]);
  expect(mats.map((m) => m.id)).toEqual(['PLA']);
  expect(mats[0].tagline).toBe('Easy print');

  const cols = normalizeColors([
    { id: 'gold', name: 'Silk Gold', hex: '#D4AF37', bordered: false, active: true },
    { id: 'hidden', name: 'Hidden', hex: '#000000', bordered: false, active: false },
    { id: 'white', name: 'Pure White', hex: '#FAFAFA', bordered: true, active: true },
  ]);
  expect(cols.map((c) => c.name)).toEqual(['Silk Gold', 'Pure White']);
  expect(cols[1].bordered).toBe(true);

  const layers = normalizeLayerHeights([
    { value: '0.12', qualityId: 'fine', active: true },
    { value: '0.28', qualityId: 'draft', active: false },
  ]);
  expect(layers.map((l) => l.layerHeight)).toEqual(['0.12']);

  const infills = normalizeInfillOptions([
    { value: 40, active: true },
    { value: 15, active: false },
    { value: 20, active: true },
  ]);
  expect(infills).toEqual([20, 40]);

  const aliasSf = normalizeStorefront({
    phno: '9876543210',
    email: 'support@vision2print.in',
    address: '42 Industrial Estate, Coimbatore',
    instagram: '@v2p_workshop',
    whatsapp: '9876543210',
  });
  expect(aliasSf.telUrl).toBe('tel:+919876543210');
  expect(aliasSf.phoneFormatted).toBe('+91 98765 43210');
  expect(aliasSf.email).toBe('support@vision2print.in');
  expect(aliasSf.address).toBe('42 Industrial Estate, Coimbatore');
  expect(aliasSf.instagramUrl).toBe('https://www.instagram.com/v2p_workshop/');
  expect(aliasSf.instagramHandle).toBe('@v2p_workshop');
  expect(aliasSf.whatsappUrl).toBe(
    `https://wa.me/919876543210?text=${encodeURIComponent(
      'Hi Vision2Print, I need help with 3D printing and a quote.'
    )}`
  );
  expect(aliasSf.whatsappDisplay).toBe('+91 98765 43210');

  const partialSf = normalizeStorefront({ email: 'only@vision2print.in' });
  expect(partialSf.email).toBe('only@vision2print.in');
  expect(partialSf.phoneDisplay).toBe('');
  expect(partialSf.address).toBe('');
  expect(partialSf.instagramUrl).toBe('');
  expect(partialSf.whatsappUrl).toBe('');
});

test('Footer shows only contact and social media details available from Firestore storefront config', () => {
  const { rerender } = render(
    <MemoryRouter>
      <ConfigContext.Provider
        value={{
          storefront: normalizeStorefront({
            phno: '91593 12491',
            email: 'hello@vision2print.in',
            address: '18 Main Road, Chennai',
            instagramUrl: 'https://www.instagram.com/vision2print_3d/',
            whatsappNumber: '919159312491',
          }),
        }}
      >
        <Footer />
      </ConfigContext.Provider>
    </MemoryRouter>
  );

  expect(screen.getByRole('heading', { level: 2, name: 'Contact' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: 'Social Media' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Call \+91 91593 12491/i })).toHaveAttribute(
    'href',
    'tel:+919159312491'
  );
  expect(screen.getByRole('link', { name: 'hello@vision2print.in' })).toHaveAttribute(
    'href',
    'mailto:hello@vision2print.in'
  );
  expect(screen.getByText('18 Main Road, Chennai')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /WhatsApp/i })).toHaveAttribute(
    'href',
    expect.stringContaining('https://wa.me/919159312491')
  );
  expect(screen.getByRole('link', { name: /Instagram/i })).toHaveAttribute(
    'href',
    'https://www.instagram.com/vision2print_3d/'
  );
  expect(screen.getByText('@vision2print_3d')).toBeInTheDocument();

  rerender(
    <MemoryRouter>
      <ConfigContext.Provider
        value={{
          storefront: normalizeStorefront({
            email: 'only@vision2print.in',
          }),
        }}
      >
        <Footer />
      </ConfigContext.Provider>
    </MemoryRouter>
  );

  expect(screen.getByRole('heading', { level: 2, name: 'Contact' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'only@vision2print.in' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { level: 2, name: 'Social Media' })).not.toBeInTheDocument();
  expect(screen.queryByText(/91593\s*12491/i)).not.toBeInTheDocument();
  expect(screen.queryByText('18 Main Road, Chennai')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /WhatsApp/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Instagram/i })).not.toBeInTheDocument();
});

test('Layout renders footer only on Home route and omits it on other routes like /orders and /cart', () => {
  const renderLayoutAt = (route) =>
    render(
      <ConfigProvider>
        <AuthProvider>
          <CartProvider>
            <MemoryRouter
              initialEntries={[route]}
              future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
            >
              <Layout />
            </MemoryRouter>
          </CartProvider>
        </AuthProvider>
      </ConfigProvider>
    );

  const homeView = renderLayoutAt('/');
  expect(document.querySelector('footer')).toBeInTheDocument();
  expect(screen.getByRole('navigation', { name: /Primary Navigation/i })).toBeInTheDocument();
  expect(screen.getByRole('navigation', { name: /Mobile Bottom Navigation/i })).toBeInTheDocument();
  homeView.unmount();

  for (const route of ['/quote', '/orders', '/cart']) {
    const view = renderLayoutAt(route);
    expect(document.querySelector('footer')).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /Primary Navigation/i })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /Mobile Bottom Navigation/i })).toBeInTheDocument();
    view.unmount();
  }

  const loginView = renderLayoutAt('/login');
  expect(document.querySelector('footer')).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: /Primary Navigation/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: /Mobile Bottom Navigation/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: /Contact Bar/i })).not.toBeInTheDocument();
  loginView.unmount();
});

test('resolveLiveHourlyRate resolves per-material machine hourly costs with legacy scalar fallback', () => {
  expect(
    resolveLiveHourlyRate(
      {
        machineHourlyRateInr: 50,
        machineHourlyRateByMaterialInr: { PLA: 40, PETG: 75, TPU: null },
      },
      'PLA'
    )
  ).toBe(40);
  expect(
    resolveLiveHourlyRate(
      {
        machineHourlyRateInr: 50,
        machineHourlyRateByMaterialInr: { PLA: 40, PETG: 75, TPU: null },
      },
      'PETG'
    )
  ).toBe(75);
  expect(
    resolveLiveHourlyRate(
      {
        machineHourlyRateInr: 50,
        machineHourlyRateByMaterialInr: { PLA: 40, PETG: 75, TPU: null },
      },
      'TPU'
    )
  ).toBeNull();
  expect(resolveLiveHourlyRate({ machineHourlyRateInr: 60 }, 'PETG')).toBe(60);
});

test('calculateLiveFirestorePricing and buildBrowserSliceResult compute Firestore INR pricing and block oversized parts', async () => {
  const firestorePricing = {
    currency: 'INR',
    machineHourlyRateInr: 15,
    machineHourlyRateByMaterialInr: { PLA: 15, PETG: 31, TPU: null },
    materialCostPerGramInr: { PLA: 5, PETG: 1.5, TPU: 1.5 },
    otherCharges: [
      { id: 'c1', title: 'Labour', amountInr: 40, active: true },
      { id: 'c2', title: 'DisabledFee', amountInr: 99, active: false },
    ],
  };

  const pricing = calculateLiveFirestorePricing({
    materialId: 'PLA',
    totalFilamentGrams: 10,
    estimatedPrintTimeSeconds: 7200,
    quantity: 2,
    pricingConfig: firestorePricing,
  });
  expect(pricing.pricingAvailable).toBe(true);
  expect(pricing.materialCost).toBe(50);
  expect(pricing.machineCost).toBe(30);
  expect(pricing.otherChargesTotal).toBe(40);
  expect(pricing.totalPrice).toBe(120);
  expect(pricing.unitPrice).toBe(60);

  const missingRate = calculateLiveFirestorePricing({
    materialId: 'TPU',
    totalFilamentGrams: 10,
    estimatedPrintTimeSeconds: 3600,
    quantity: 1,
    pricingConfig: firestorePricing,
  });
  expect(missingRate.pricingAvailable).toBe(false);
  expect(missingRate.unitPrice).toBeNull();

  const stlFile = new File(
    ['solid box\nvertex 0 0 0\nvertex 30 0 0\nvertex 0 20 10\nendsolid box'],
    'bracket.stl',
    { type: 'model/stl' }
  );
  const parsed = await parse3DModelFile(stlFile);

  const browserQuote = buildBrowserSliceResult({
    parsed,
    materialId: 'PLA',
    layerHeight: '0.2',
    infill: 20,
    quantity: 1,
    pricingConfig: firestorePricing,
  });
  expect(browserQuote.sliceResult.printable).toBe(true);
  expect(browserQuote.sliceResult.pricing.pricingAvailable).toBe(true);
  expect(browserQuote.sliceResult.quotationToken.mode).toBe('client');
  expect(browserQuote.sliceResult.pricing.otherChargesTotal).toBe(40);

  const oversized = buildBrowserSliceResult({
    parsed: {
      fileExtension: 'stl',
      volumeCm3: 200,
      dimensions: { lengthMm: 260, widthMm: 50, heightMm: 50 },
    },
    materialId: 'PLA',
    quantity: 1,
    pricingConfig: firestorePricing,
  });
  expect(oversized.sliceResult.printable).toBe(false);
  expect(oversized.sliceResult.quotationToken).toBeNull();
  expect(oversized.sliceResult.safety.fatalBlockers.length).toBeGreaterThan(0);

  // Calibrated Ender-3 V3 SE weight & time physics assertions across shape regimes
  const cubePla = buildBrowserSliceResult({
    parsed: {
      fileExtension: 'stl',
      volumeCm3: 8.0,
      surfaceAreaCm2: 24.0,
      dimensions: { lengthMm: 20, widthMm: 20, heightMm: 20 },
    },
    materialId: 'PLA',
    layerHeight: '0.2',
    infill: 20,
    quantity: 1,
    pricingConfig: firestorePricing,
  });
  expect(cubePla.sliceResult.slicing.totalFilamentGrams).toBeGreaterThanOrEqual(3.5);
  expect(cubePla.sliceResult.slicing.totalFilamentGrams).toBeLessThanOrEqual(4.5);
  expect(cubePla.sliceResult.slicing.estimatedPrintTimeSeconds).toBeGreaterThanOrEqual(650);
  expect(cubePla.sliceResult.slicing.estimatedPrintTimeSeconds).toBeLessThanOrEqual(1100);

  const cubeTpu = buildBrowserSliceResult({
    parsed: {
      fileExtension: 'stl',
      volumeCm3: 8.0,
      surfaceAreaCm2: 24.0,
      dimensions: { lengthMm: 20, widthMm: 20, heightMm: 20 },
    },
    materialId: 'TPU',
    layerHeight: '0.2',
    infill: 20,
    quantity: 1,
    pricingConfig: { ...firestorePricing, machineHourlyRateByMaterialInr: { ...firestorePricing.machineHourlyRateByMaterialInr, TPU: 45 } },
  });
  expect(cubeTpu.sliceResult.slicing.estimatedPrintTimeSeconds).toBeGreaterThan(
    cubePla.sliceResult.slicing.estimatedPrintTimeSeconds * 1.4
  );

  const hollowPart = buildBrowserSliceResult({
    parsed: {
      fileExtension: 'stl',
      volumeCm3: 6.85,
      surfaceAreaCm2: 79.04,
      dimensions: { lengthMm: 32, widthMm: 32, heightMm: 22 },
    },
    materialId: 'PLA',
    layerHeight: '0.2',
    infill: 20,
    quantity: 1,
    pricingConfig: firestorePricing,
  });
  expect(hollowPart.sliceResult.slicing.totalFilamentGrams).toBeGreaterThanOrEqual(5.8);
  expect(hollowPart.sliceResult.slicing.totalFilamentGrams).toBeLessThanOrEqual(8.5);

  const largePart = buildBrowserSliceResult({
    parsed: {
      fileExtension: 'stl',
      volumeCm3: 456,
      surfaceAreaCm2: 853.6,
      dimensions: { lengthMm: 200, widthMm: 190, heightMm: 12 },
    },
    materialId: 'PLA',
    layerHeight: '0.2',
    infill: 20,
    quantity: 1,
    pricingConfig: firestorePricing,
  });
  expect(largePart.sliceResult.slicing.totalFilamentGrams).toBeGreaterThanOrEqual(160);
  expect(largePart.sliceResult.slicing.totalFilamentGrams).toBeLessThanOrEqual(200);
  expect(largePart.sliceResult.slicing.estimatedPrintTimeSeconds).toBeGreaterThanOrEqual(25000);
  expect(largePart.sliceResult.slicing.estimatedPrintTimeSeconds).toBeLessThanOrEqual(33000);
});

test('Quote page quotes locally using Firestore pricing in browser-only mode without backend requests', async () => {
  const prevSlicerMode = process.env.REACT_APP_SLICER_MODE;
  process.env.REACT_APP_SLICER_MODE = 'browser';
  const fetchSpy = jest.spyOn(global, 'fetch');

  const livePricing = {
    currency: 'INR',
    machineHourlyRateInr: 15,
    machineHourlyRateByMaterialInr: { PLA: 15, PETG: 31, TPU: null },
    materialCostPerGramInr: { PLA: 5, PETG: 1.5, TPU: 1.5 },
    otherCharges: [{ id: 'pack', title: 'Packing', amountInr: 15, active: true }],
  };

  try {
    render(
      <MemoryRouter
        initialEntries={['/quote']}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <ConfigContext.Provider
          value={{
            storefront: normalizeStorefront(),
            technologies: normalizeTechnologies(),
            materials: normalizeMaterials(),
            colors: normalizeColors(),
            layerHeights: normalizeLayerHeights(),
            infillOptions: normalizeInfillOptions(),
            pricing: livePricing,
          }}
        >
          <AuthProvider>
            <CartProvider>
              <Quote />
            </CartProvider>
          </AuthProvider>
        </ConfigContext.Provider>
      </MemoryRouter>
    );

    const stlFile = new File(
      ['solid p\nvertex 0 0 0\nvertex 40 0 0\nvertex 0 30 20\nendsolid p'],
      'browser_bracket.stl',
      { type: 'model/stl' }
    );
    const fileInput = document.getElementById('model-file-upload');
    fireEvent.change(fileInput, { target: { files: [stlFile] } });

    await waitFor(() => {
      expect(screen.getByText('browser_bracket.stl')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Slicing unavailable/i)).not.toBeInTheDocument();

    const addBtn = screen.getByRole('button', { name: /Sign In & Add to Cart/i });
    expect(addBtn).toBeEnabled();

    const qtyInput = screen.getByLabelText(/Quantity for browser_bracket\.stl/i);
    const initialLineText = screen.getByTestId(/line-total-/).textContent;
    fireEvent.change(qtyInput, { target: { value: '3' } });

    await waitFor(() => {
      expect(screen.getByTestId(/line-total-/).textContent).not.toBe(initialLineText);
    });

    fireEvent.change(screen.getByLabelText('Material'), { target: { value: 'TPU' } });
    await waitFor(() => {
      expect(screen.getAllByText(/Pricing Unavailable/i).length).toBeGreaterThanOrEqual(1);
    });

    const slicerCalls = fetchSpy.mock.calls.filter(([url]) => String(url).includes('/api/v1/'));
    expect(slicerCalls).toHaveLength(0);
  } finally {
    process.env.REACT_APP_SLICER_MODE = prevSlicerMode;
    fetchSpy.mockRestore();
  }
});
