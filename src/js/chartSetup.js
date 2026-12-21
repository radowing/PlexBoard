// ── CHART.JS ──────────────────────────────────────────────────────────────────
// Chart.js bundled from npm, with only the pieces PlexBoard draws registered:
// bar, line (with fill) and doughnut charts on category/linear axes, plus the
// legend (bandwidth chart) and tooltips (stats charts).

import {
  Chart,
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  DoughnutController,
  ArcElement,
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
  DoughnutController,
  ArcElement,
  CategoryScale,
  LinearScale,
  Filler,
  Legend,
  Tooltip,
);

export { Chart };
