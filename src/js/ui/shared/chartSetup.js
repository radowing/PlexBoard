// ── CHART.JS ──────────────────────────────────────────────────────────────────
// Chart.js bundled from npm, with only the pieces PlexBoard draws registered:
// bar and line (with fill) charts on category/linear axes. Legends and tooltips
// are the page's own.

import {
  Chart,
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Filler,
} from 'chart.js';

Chart.register(
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Filler,
);

export { Chart };
