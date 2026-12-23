// ── CHART.JS ──────────────────────────────────────────────────────────────────
// Chart.js bundled from npm, with only the pieces PlexBoard draws registered:
// bar and line (with fill) charts on category/linear axes, plus the
// legend (bandwidth chart) and tooltips (stats chart).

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
  Legend,
  Tooltip,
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
  Legend,
  Tooltip,
);

export { Chart };
