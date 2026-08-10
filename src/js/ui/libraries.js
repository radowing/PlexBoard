import { state } from '../state.js';
import { getPlexHeaders } from '../api.js';
import { formatRelativeTime } from '../utils.js';

export async function fetchLibraries(force = false) {
  if (state.connectionStatus !== 'connected') return;
  if (!force && state.librariesLoaded) return;

  try {
    const res = await fetch(`${state.plexUrl}/library/sections?X-Plex-Token=${state.plexToken}`, {
      headers: getPlexHeaders()
    });

    if (!res.ok) throw new Error('API_ERROR');
    const data = await res.json();

    const libraries = data.MediaContainer.Directory || [];
    state.librariesCache = libraries;
    state.librariesLoaded = true;
    
    state.DOM.kpiLibraries.textContent = libraries.length;

    const countAllSpan = document.getElementById('lib-count-all');
    const scannedAllSpan = document.getElementById('lib-scanned-all');
    const totalCountSpan = document.getElementById('lib-total-count');
    
    if (totalCountSpan) totalCountSpan.textContent = libraries.length;
    
    let totalItems = 0;
    let latestScannedAt = 0;

    const promises = libraries.map(async (lib) => {
      if (lib.scannedAt && lib.scannedAt > latestScannedAt) {
        latestScannedAt = lib.scannedAt;
      }
      try {
        const sizeRes = await fetch(`${state.plexUrl}/library/sections/${lib.key}/all?X-Plex-Container-Start=0&X-Plex-Container-Size=0&X-Plex-Token=${state.plexToken}`, {
          headers: getPlexHeaders()
        });
        if (sizeRes.ok) {
          const sizeData = await sizeRes.json();
          const count = sizeData.MediaContainer.totalSize || sizeData.MediaContainer.size || 0;
          lib.itemCount = count;
          totalItems += count;
        }
      } catch (e) {
        console.warn('Failed to fetch size for library:', lib.key, e);
      }
    });

    await Promise.all(promises);

    if (countAllSpan) {
      countAllSpan.textContent = totalItems.toLocaleString();
    }
    
    if (scannedAllSpan) {
      scannedAllSpan.textContent = latestScannedAt > 0 ? formatRelativeTime(latestScannedAt) : 'Never';
    }

    const compBar = document.getElementById('lib-composition-bar');
    const compLegend = document.getElementById('lib-composition-legend');
    const compTotal = document.getElementById('lib-composition-total');

    if (compBar && compLegend) {
      if (totalItems === 0) {
        compBar.innerHTML = '<div style="width: 100%; background: var(--bg-surface-elevated);"></div>';
        compLegend.innerHTML = '<span>No items found</span>';
        if (compTotal) compTotal.textContent = '';
      } else {
        if (compTotal) compTotal.textContent = totalItems.toLocaleString() + ' Items';

        const sortedLibs = [...libraries].sort((a, b) => (b.itemCount || 0) - (a.itemCount || 0));
        
        const palette = [
          '#e5a00d', '#16a34a', '#3b82f6', '#9333ea', 
          '#ec4899', '#ef4444', '#06b6d4', '#f97316'
        ];

        let barHtml = '';
        let legendHtml = '';
        
        sortedLibs.forEach((lib, idx) => {
          const count = lib.itemCount || 0;
          if (count === 0) return;
          const pct = (count / totalItems) * 100;
          const color = palette[idx % palette.length];
          
          barHtml += `<div style="width: ${pct}%; background-color: ${color}; transition: width 0.3s ease;" title="${lib.title}: ${count.toLocaleString()} (${pct.toFixed(1)}%)"></div>`;
          
          legendHtml += `
            <div class="library-composition-legend-item">
              <div class="library-composition-legend-dot" style="background-color: ${color};"></div>
              <span class="library-composition-legend-label">${lib.title}</span>
              <span class="stats-num library-composition-legend-value">${count.toLocaleString()}</span>
            </div>
          `;
        });
        
        compBar.innerHTML = barHtml;
        compLegend.innerHTML = legendHtml;
      }
    }

  } catch (err) {
    console.error('Fetch libraries failed:', err);
    const countAllSpan = document.getElementById('lib-count-all');
    if (countAllSpan) countAllSpan.textContent = 'Error';
  }
}

export async function scanAllLibraries() {
  if (!state.librariesCache || state.librariesCache.length === 0) return;

  const btn = document.getElementById('btn-scan-all');
  const oldContent = btn.innerHTML;
  
  btn.disabled = true;
  btn.innerHTML = '<span style="font-size: var(--font-md); font-weight: 600; color: var(--text-primary);">Scanning All...</span>';

  try {
    const promises = state.librariesCache.map(lib => 
      fetch(`${state.plexUrl}/library/sections/${lib.key}/refresh?X-Plex-Token=${state.plexToken}`, {
        method: 'GET',
        headers: getPlexHeaders()
      }).catch(err => {
        console.error(`Scan library ${lib.key} failed in scanAll:`, err);
        return { ok: false };
      })
    );

    await Promise.all(promises);

    setTimeout(() => {
      btn.disabled = false;
      btn.innerHTML = oldContent;
      
      state.librariesLoaded = false; 
      fetchLibraries(true); 
    }, 4000);

  } catch (err) {
    console.error('Scan all libraries failed:', err);
    btn.innerHTML = '<span style="font-size: var(--font-md); font-weight: 600; color: var(--error-fg);">Failed</span>';
    setTimeout(() => {
      btn.disabled = false;
      btn.innerHTML = oldContent;
    }, 2000);
  }
}
