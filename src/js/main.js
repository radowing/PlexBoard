// ── PlexBoard – main application module ──────────────────────────────────────
// All app state, logic, API calls, and UI rendering live here.
// Pure utility helpers are imported from ./utils.js.
// TODO (next pass): split into state.js, api.js, auth.js, ui/* sub-modules.
import { formatRelativeTime, formatDuration, formatStatsDuration, normalizePlatform } from './utils.js';
import '../css/style.css';

    // State Management (stored in-memory, session only)

    let plexUrl = '';
    let plexToken = '';
    let serverName = 'Offline';
    let serverVersion = '0.0.0';
    let connectionStatus = 'disconnected'; // 'connected' or 'disconnected'
    
    // Plex OAuth & Discovery variables
    let discoveredServers = [];
    let currentPinId = null;
    let plexPollInterval = null;
    let authPopup = null;
    
    let activeTab = 'overview';
    let theme = 'dark';
    
    // Polling Intervals
    let pollingInterval = 5000; // ms
    let statusPollTimer = null;
    let secondsSinceUpdate = 0;
    let counterTimer = null;
    let autoRefreshActive = true;
    
    // Bandwidth History (up to 60 points)
    const MAX_CHART_POINTS = 60;
    const bandwidthData = {
      labels: [],
      lan: [],
      wan: []
    };
    let bandwidthChartInstance = null;

    // Library breakdown details
    let libraryChartInstance = null;
    let librariesCache = [];

    // Stats Tab state
    let _statsLoaded = false;
    let _statsAdminUsername = null; // Resolved on first stats fetch
    let _accountsMap = {};          // accountID (number) -> display name
    let _accountsMapPromise = null; // Promise to sync concurrent fetches
    let statsPlaysChartInstance = null;
    let statsPlaybackMethodChartInstance = null;
    let statsContentTypeChartInstance = null;
    let statsAvgDurationChartInstance = null;
    let statsPlatformChartInstance = null;
    const STATS_DAYS = 30;

    // Metadata Duration Cache using localStorage
    const DURATION_CACHE_KEY = 'plexboard_duration_cache';
    let _durationCache = {};
    try {
      _durationCache = JSON.parse(localStorage.getItem(DURATION_CACHE_KEY)) || {};
    } catch (_) {
      _durationCache = {};
    }

    function saveDurationCache() {
      try {
        localStorage.setItem(DURATION_CACHE_KEY, JSON.stringify(_durationCache));
      } catch (err) {
        console.warn('Failed to save duration cache to localStorage:', err);
      }
    }

    async function fetchMissingDurations(ratingKeys) {
      if (connectionStatus !== 'connected') return;
      const missingKeys = [...new Set(ratingKeys)].filter(key => key && _durationCache[key] === undefined);
      if (missingKeys.length === 0) return;

      const batchSize = 10;
      for (let i = 0; i < missingKeys.length; i += batchSize) {
        const batch = missingKeys.slice(i, i + batchSize);
        await Promise.all(batch.map(async (key) => {
          try {
            const res = await fetch(`${plexUrl}/library/metadata/${key}?X-Plex-Token=${plexToken}`, {
              headers: getPlexHeaders()
            });
            if (res.ok) {
              const data = await res.json();
              const metadata = data.MediaContainer?.Metadata?.[0];
              if (metadata && metadata.duration) {
                const durMs = parseInt(metadata.duration);
                _durationCache[key] = durMs > 100000 ? Math.floor(durMs / 1000) : Math.floor(durMs);
                return;
              }
            }
          } catch (e) {
            console.warn(`Failed to fetch duration for key ${key}:`, e);
          }
          // Fallback flag to prevent redundant API queries for unavailable/deleted items
          _durationCache[key] = null;
        }));
      }
      saveDurationCache();
    }

    function getItemDuration(item) {
      if (!item) return 0;
      
      // 1. If the item already has a valid duration, use it
      if (item.duration && item.duration > 0) {
        return item.duration > 100000
          ? Math.floor(item.duration / 1000)
          : Math.floor(item.duration);
      }
      
      // 2. Check the localStorage duration cache
      const key = item.ratingKey;
      if (key && _durationCache[key] !== undefined && _durationCache[key] !== null) {
        return _durationCache[key];
      }
      
      // 3. Fallback estimated duration in seconds
      if (item.type === 'movie') return 6000;
      if (item.type === 'episode') return 2400;
      if (item.type === 'track') return 210;
      return 1800;
    }

    // History state
    let historyCached = [];
    let filteredHistory = [];
    let historyPage = 1;
    const HISTORY_LIMIT = 20;
    let historyTotalCount = 0;
    let historyUsersSet = new Set();
    let currentHistoryUserFilter = '';

    // Session search filter term
    let sessionSearchTerm = '';

    // All sessions from last fetch (unfiltered)
    let _allSessions = [];

    // Progress interpolation: tracks per-session live offset
    const _progressTrackers = new Map(); // sessionKey -> {startOffset, startTime, duration, paused}
    let _progressRafId = null;

    // Error retry state
    let _retryCountdown = 0;
    let _retryTimer = null;

    // Cached DOM references for hot-path elements (avoids repeated getElementById calls)
    const DOM = {};
    function initDOMCache() {
      DOM.kpiActiveStreams    = document.getElementById('kpiActiveStreams');
      DOM.kpiTranscoding     = document.getElementById('kpiTranscoding');
      DOM.kpiLibraries       = document.getElementById('kpiLibraries');
      DOM.kpiServerVersion   = document.getElementById('kpiServerVersion');
      DOM.lastUpdatedText    = document.getElementById('lastUpdatedText');
      DOM.statusDot          = document.getElementById('statusDot');
      DOM.globalCorsWarning  = document.getElementById('globalCorsWarning');
      DOM.sessionsGrid       = document.getElementById('sessionsGrid');
      DOM.sessionsCountBadge = document.getElementById('sessionsCountBadge');
      DOM.overviewMiniList   = document.getElementById('overviewMiniSessionsList');
      DOM.historyTableBody   = document.getElementById('historyTableBody');
      DOM.historyUserFilter  = document.getElementById('historyUserFilter');
      DOM.historyPagLabel    = document.getElementById('historyPaginationLabel');
      DOM.btnPrevHistory     = document.getElementById('btnPrevHistory');
      DOM.btnNextHistory     = document.getElementById('btnNextHistory');
      DOM.librariesGrid      = document.getElementById('librariesGrid');
      DOM.sessionsSearchInput = document.getElementById('sessionsSearchInput');
      DOM.retryCountdown     = document.getElementById('retryCountdown');
      DOM.btnRetryConnection = document.getElementById('btnRetryConnection');
    }

    // Memoized avatar color cache — avoids re-hashing the same username on every render tick
    const _avatarColorCache = new Map();

    // Map to cache registered Plex devices by ID: id -> { name, platform }
    let _devicesMap = {};

    // Library fetch guard — only re-fetch if forced or not yet loaded
    let _librariesLoaded = false;

    // Track rendered session IDs to avoid unnecessary full DOM rebuilds
    let _lastRenderedSessionIds = '';

    // Track history user set size to avoid unnecessary dropdown rebuilds
    let _lastHistoryUserSetSize = -1;

    // Initialize Page on load
    window.addEventListener('DOMContentLoaded', () => {
      initDOMCache();

      // Setup Initial empty chart points
      const now = new Date();
      for (let i = MAX_CHART_POINTS - 1; i >= 0; i--) {
        const timeStr = new Date(now.getTime() - i * 5000).toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false
        });
        bandwidthData.labels.push(timeStr);
        bandwidthData.lan.push(0);
        bandwidthData.wan.push(0);
      }
      
      // Restore theme from localStorage, fall back to system preference
      const savedTheme = localStorage.getItem('plexboardTheme');
      if (savedTheme === 'light' || (!savedTheme && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches)) {
        document.body.classList.add('light-theme');
        theme = 'light';
        updateThemeToggleIcon();
      }

      // Handle visibility change: pause polling when tab is hidden
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          stopTimers();
        } else {
          startTimers();
          if (connectionStatus === 'connected') {
            fetchLatestStats();
          }
        }
      });

      // Register keyboard shortcuts
      document.addEventListener('keydown', handleKeyboardShortcut);

      // Check localStorage for saved credentials on startup
      const storedUrl = localStorage.getItem('plexUrl');
      const storedToken = localStorage.getItem('plexToken');
      
      if (storedUrl && storedToken) {
        autoConnect(storedUrl, storedToken);
      } else {
        showSetupModal();
      }
    });

    // After successful connect, restore the last active tab
    function restoreLastTab() {
      const savedTab = localStorage.getItem('plexboardTab');
      if (savedTab && savedTab !== 'overview') {
        switchTab(savedTab);
      }
    }

    // Helper functions
    function showSetupModal() {
      document.documentElement.classList.remove('auth-precheck');
      document.getElementById('setupModal').style.display = 'flex';
      document.getElementById('app').style.display = 'none';
      stopTimers();
    }

    function hideSetupModal() {
      document.getElementById('setupModal').style.display = 'none';
      document.getElementById('app').style.display = 'flex';
      startTimers();
    }

    function getOrCreateClientIdentifier() {
      let clientId = localStorage.getItem('plexClientIdentifier');
      if (!clientId) {
        // Generate a simple, unique 32-char hex client identifier
        const array = new Uint8Array(16);
        window.crypto.getRandomValues(array);
        clientId = Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
        localStorage.setItem('plexClientIdentifier', clientId);
      }
      return clientId;
    }

    function toggleManualConnection(showManual) {
      const authSection = document.getElementById('plexAuthSection');
      const manualForm = document.getElementById('setupForm');
      const feedback = document.getElementById('setupFeedback');
      
      feedback.style.display = 'none';
      
      if (showManual) {
        authSection.style.display = 'none';
        manualForm.style.display = 'flex';
      } else {
        authSection.style.display = 'flex';
        manualForm.style.display = 'none';
      }
    }

    async function loginWithPlex() {
      const feedback = document.getElementById('setupFeedback');
      const progressDiv = document.getElementById('authProgress');
      const statusText = document.getElementById('authStatusText');
      const codeDisplay = document.getElementById('authCodeDisplay');
      const manualLink = document.getElementById('authManualLink');
      const linkUrl = document.getElementById('authLinkUrl');
      const btnPlexLogin = document.getElementById('btnPlexLogin');

      feedback.style.display = 'none';
      progressDiv.style.display = 'flex';
      statusText.textContent = 'Generating sign-in code...';
      codeDisplay.style.display = 'none';
      manualLink.style.display = 'none';
      btnPlexLogin.disabled = true;

      const clientId = getOrCreateClientIdentifier();
      
      try {
        const response = await fetch('https://plex.tv/api/v2/pins', {
          method: 'POST',
          headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
            'X-Plex-Client-Identifier': clientId,
            'X-Plex-Product': 'PlexBoard'
          },
          body: JSON.stringify({ strong: true })
        });

        if (!response.ok) throw new Error('Failed to generate PIN');

        const pinData = await response.json();
        currentPinId = pinData.id;
        const code = pinData.code;

        codeDisplay.textContent = code;
        codeDisplay.style.display = 'block';
        statusText.textContent = 'Authorize PlexBoard in the popup window. Code:';

        const authUrl = `https://app.plex.tv/auth#?clientID=${clientId}&code=${code}&context%5Bdevice%5D%5Bproduct%5D=PlexBoard`;
        linkUrl.href = authUrl;
        manualLink.style.display = 'block';

        // Open popup window
        const width = 600;
        const height = 700;
        const left = (window.screen.width - width) / 2;
        const top = (window.screen.height - height) / 2;
        authPopup = window.open(authUrl, 'PlexAuth', `width=${width},height=${height},top=${top},left=${left}`);

        if (!authPopup || authPopup.closed || typeof authPopup.closed == 'undefined') {
          statusText.textContent = 'Popup blocked. Please click the link below to authorize:';
        }

        // Start Polling
        if (plexPollInterval) clearInterval(plexPollInterval);
        
        plexPollInterval = setInterval(async () => {
          try {
            const pollResponse = await fetch(`https://plex.tv/api/v2/pins/${currentPinId}`, {
              method: 'GET',
              headers: {
                'Accept': 'application/json',
                'X-Plex-Client-Identifier': clientId
              }
            });

            if (!pollResponse.ok) return;

            const pollData = await pollResponse.json();
            
            if (pollData.authToken) {
              clearInterval(plexPollInterval);
              plexPollInterval = null;
              
              if (authPopup && !authPopup.closed) {
                authPopup.close();
              }

              codeDisplay.style.display = 'none';
              manualLink.style.display = 'none';
              progressDiv.style.display = 'none';
              localStorage.setItem('plexUserToken', pollData.authToken);
              
              statusText.textContent = 'Plex authorized! Finding servers...';
              progressDiv.style.display = 'flex';
              
              await discoverAndSelectServer(pollData.authToken);
            }
          } catch (pollErr) {
            console.error('Error polling PIN:', pollErr);
          }
        }, 1500);

      } catch (err) {
        console.error('Error starting Plex auth:', err);
        feedback.textContent = 'Failed to initiate Plex authentication. Try again or connect manually.';
        feedback.className = 'feedback-message error';
        feedback.style.display = 'block';
        progressDiv.style.display = 'none';
        btnPlexLogin.disabled = false;
      }
    }

    async function discoverAndSelectServer(userToken) {
      const clientId = getOrCreateClientIdentifier();
      const feedback = document.getElementById('setupFeedback');
      const progressDiv = document.getElementById('authProgress');
      const statusText = document.getElementById('authStatusText');
      const serverSelectorSection = document.getElementById('serverSelectorSection');
      const serverSelect = document.getElementById('serverSelect');
      const btnPlexLogin = document.getElementById('btnPlexLogin');

      try {
        statusText.textContent = 'Discovering Plex Media Servers...';
        
        const response = await fetch('https://plex.tv/api/v2/resources?includeHttps=1&includeRelay=1', {
          method: 'GET',
          headers: {
            'Accept': 'application/json',
            'X-Plex-Client-Identifier': clientId,
            'X-Plex-Token': userToken
          }
        });

        if (!response.ok) throw new Error('Failed to retrieve servers');

        const resources = await response.json();
        
        discoveredServers = resources.filter(res => res.provides && res.provides.split(',').includes('server'));

        if (discoveredServers.length === 0) {
          feedback.textContent = 'No Plex Media Servers found on your account. Verify your server is online.';
          feedback.className = 'feedback-message error';
          feedback.style.display = 'block';
          progressDiv.style.display = 'none';
          btnPlexLogin.disabled = false;
          return;
        }

        progressDiv.style.display = 'none';

        if (discoveredServers.length === 1) {
          const singleServer = discoveredServers[0];
          statusText.textContent = `Connecting to ${singleServer.name}...`;
          progressDiv.style.display = 'flex';
          await attemptConnectToServer(singleServer);
        } else {
          serverSelect.innerHTML = '';
          discoveredServers.forEach((srv, index) => {
            const opt = document.createElement('option');
            opt.value = index;
            opt.textContent = `${srv.name} (v${srv.productVersion || 'Unknown'})` + (srv.owned ? '' : ' (Shared)');
            serverSelect.appendChild(opt);
          });
          serverSelectorSection.style.display = 'flex';
        }

      } catch (err) {
        console.error('Error discovering servers:', err);
        feedback.textContent = 'Failed to load servers. Check connection and try again.';
        feedback.className = 'feedback-message error';
        feedback.style.display = 'block';
        progressDiv.style.display = 'none';
        btnPlexLogin.disabled = false;
      }
    }

    async function connectToChosenServer() {
      const serverSelect = document.getElementById('serverSelect');
      const selectedIndex = serverSelect.value;
      const server = discoveredServers[selectedIndex];
      
      const serverSelectorSection = document.getElementById('serverSelectorSection');
      serverSelectorSection.style.display = 'none';
      
      const progressDiv = document.getElementById('authProgress');
      const statusText = document.getElementById('authStatusText');
      progressDiv.style.display = 'flex';
      statusText.textContent = `Connecting to ${server.name}...`;

      await attemptConnectToServer(server);
    }

    async function attemptConnectToServer(server) {
      const feedback = document.getElementById('setupFeedback');
      const progressDiv = document.getElementById('authProgress');
      const serverSelectorSection = document.getElementById('serverSelectorSection');
      const btnPlexLogin = document.getElementById('btnPlexLogin');

      if (!server.connections || server.connections.length === 0) {
        feedback.textContent = `No network connections found for server "${server.name}".`;
        feedback.className = 'feedback-message error';
        feedback.style.display = 'block';
        progressDiv.style.display = 'none';
        if (discoveredServers.length > 1) serverSelectorSection.style.display = 'flex';
        else btnPlexLogin.disabled = false;
        return;
      }

      const serverToken = server.accessToken || localStorage.getItem('plexUserToken');

      try {
        const workingUrl = await testServerConnections(server.connections, serverToken);
        
        if (!workingUrl) {
          throw new Error('All connections failed');
        }

        // Verify and fetch server info
        const testRes = await fetch(`${workingUrl}/?X-Plex-Token=${serverToken}`, {
          method: 'GET',
          headers: { 'Accept': 'application/json' }
        });

        if (!testRes.ok) throw new Error('Verification failed');
        const data = await testRes.json();

        localStorage.setItem('plexUrl', workingUrl);
        localStorage.setItem('plexToken', serverToken);
        localStorage.setItem('plexServerId', server.clientIdentifier);
        
        plexUrl = workingUrl;
        plexToken = serverToken;
        serverName = data.MediaContainer.friendlyName || data.MediaContainer.title || server.name;
        serverVersion = data.MediaContainer.version || '0.0.0';
        connectionStatus = 'connected';

        document.getElementById('topBarServerName').textContent = serverName;
        document.getElementById('topBarServerVersion').textContent = `v${serverVersion}`;
        document.getElementById('statusDot').className = 'status-dot green';
        document.getElementById('globalCorsWarning').style.display = 'none';

        hideSetupModal();
        progressDiv.style.display = 'none';
        feedback.style.display = 'none';
        btnPlexLogin.disabled = false;

        fetchLatestStats();
        fetchLibraries();
        restoreLastTab();

      } catch (err) {
        console.error('Failed to connect:', err);
        feedback.textContent = `Could not reach "${server.name}". Check network or configure Allowed Origins in Plex Settings.`;
        feedback.className = 'feedback-message error';
        feedback.style.display = 'block';
        progressDiv.style.display = 'none';
        
        if (discoveredServers.length > 1) {
          serverSelectorSection.style.display = 'flex';
        } else {
          btnPlexLogin.disabled = false;
        }
      }
    }

    async function testServerConnections(connections, token) {
      const controller = new AbortController();
      const timeoutMs = 4000;
      
      const promises = connections.map(async (conn) => {
        const url = conn.uri;
        const testUrl = `${url}/?X-Plex-Token=${token}`;
        
        // Timeout handling
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Timeout')), timeoutMs)
        );

        const fetchPromise = (async () => {
          const res = await fetch(testUrl, {
            method: 'GET',
            headers: { 'Accept': 'application/json' },
            signal: controller.signal
          });
          if (res.ok) return url;
          throw new Error('HTTP status error');
        })();

        return Promise.race([fetchPromise, timeoutPromise]);
      });

      return new Promise((resolve) => {
        let rejectedCount = 0;
        let resolved = false;

        if (promises.length === 0) {
          resolve(null);
          return;
        }

        promises.forEach((p) => {
          p.then((val) => {
            if (!resolved) {
              resolved = true;
              controller.abort();
              resolve(val);
            }
          }).catch(() => {
            rejectedCount++;
            if (rejectedCount === promises.length && !resolved) {
              resolve(null);
            }
          });
        });

        setTimeout(() => {
          if (!resolved) {
            resolved = true;
            controller.abort();
            resolve(null);
          }
        }, timeoutMs + 200);
      });
    }

    async function autoConnect(url, token) {
      // Pre-fill fields in the modal
      document.getElementById('setupPlexUrl').value = url;
      document.getElementById('setupPlexToken').value = token;
      
      const feedback = document.getElementById('setupFeedback');
      feedback.style.display = 'block';
      feedback.className = 'feedback-message success';
      feedback.textContent = 'Auto-connecting to server...';
      
      const splashSub = document.getElementById('splashSubtitle');
      if (splashSub) {
        splashSub.textContent = 'Connecting to server...';
      }

      try {
        const autoConnectController = new AbortController();
        const autoConnectTimeout = setTimeout(() => autoConnectController.abort(), 6000);
        let testRes;
        try {
          testRes = await fetch(`${url}/?X-Plex-Token=${token}`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' },
            signal: autoConnectController.signal
          });
        } finally {
          clearTimeout(autoConnectTimeout);
        }

        if (!testRes.ok) throw new Error('API_ERROR');

        const data = await testRes.json();
        
        plexUrl = url;
        plexToken = token;
        serverName = data.MediaContainer.friendlyName || data.MediaContainer.title || 'Plex Server';
        serverVersion = data.MediaContainer.version || '0.0.0';
        connectionStatus = 'connected';

        // Update top bar details
        document.getElementById('topBarServerName').textContent = serverName;
        document.getElementById('topBarServerVersion').textContent = `v${serverVersion}`;
        document.getElementById('statusDot').className = 'status-dot green';
        document.getElementById('globalCorsWarning').style.display = 'none';
        hideSetupModal();
        feedback.style.display = 'none';
        
        // Trigger first fetches
        fetchLatestStats();
        // Load library details
        fetchLibraries();
        restoreLastTab();
        
      } catch (err) {
        console.warn('Direct connection failed. Attempting connection recovery via Plex.tv...', err);
        
        const userToken = localStorage.getItem('plexUserToken');
        const serverId = localStorage.getItem('plexServerId');
        
        if (userToken && serverId) {
          feedback.textContent = 'Reconnecting to Plex Server...';
          const splashSub = document.getElementById('splashSubtitle');
          if (splashSub) {
            splashSub.textContent = 'Reconnecting to Plex Server...';
          }
          try {
            const clientId = getOrCreateClientIdentifier();
            const response = await fetch('https://plex.tv/api/v2/resources?includeHttps=1&includeRelay=1', {
              method: 'GET',
              headers: {
                'Accept': 'application/json',
                'X-Plex-Client-Identifier': clientId,
                'X-Plex-Token': userToken
              }
            });
            
            if (response.ok) {
              const resources = await response.json();
              const server = resources.find(res => res.provides && res.provides.split(',').includes('server') && res.clientIdentifier === serverId);
              
              if (server) {
                const serverToken = server.accessToken || userToken;
                const workingUrl = await testServerConnections(server.connections, serverToken);
                
                if (workingUrl) {
                  // Connect and update stored values
                  localStorage.setItem('plexUrl', workingUrl);
                  localStorage.setItem('plexToken', serverToken);
                  
                  plexUrl = workingUrl;
                  plexToken = serverToken;
                  
                  // Verification fetch
                  const verificationRes = await fetch(`${workingUrl}/?X-Plex-Token=${serverToken}`, {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' }
                  });
                  
                  if (verificationRes.ok) {
                    const data = await verificationRes.json();
                    serverName = data.MediaContainer.friendlyName || data.MediaContainer.title || server.name;
                    serverVersion = data.MediaContainer.version || '0.0.0';
                    connectionStatus = 'connected';

                    document.getElementById('topBarServerName').textContent = serverName;
                    document.getElementById('topBarServerVersion').textContent = `v${serverVersion}`;
                    document.getElementById('statusDot').className = 'status-dot green';
                    document.getElementById('globalCorsWarning').style.display = 'none';

                    hideSetupModal();
                    feedback.style.display = 'none';
                    fetchLatestStats();
                    fetchLibraries();
                    restoreLastTab();
                    return; // Successfully recovered!
                  }
                }
              }
            }
          } catch (recoveryErr) {
            console.error('Plex connection recovery failed:', recoveryErr);
          }
        }
        
        console.error('Auto connection failed completely:', err);
        feedback.className = 'feedback-message error';
        feedback.textContent = 'Auto-connect failed. Verify credentials below.';
        showSetupModal();
      }
    }

    function togglePasswordVisibility(id, btn) {
      const input = document.getElementById(id);
      if (input.type === 'password') {
        input.type = 'text';
        btn.textContent = 'Hide';
      } else {
        input.type = 'password';
        btn.textContent = 'Show';
      }
    }

    // Tab Switcher
    function switchTab(tabId) {
      if (activeTab === tabId && tabId !== 'libraries' && tabId !== 'history') return; // Skip no-op switches
      activeTab = tabId;
      
      // Update Sidebar Items — use cached querySelectorAll result
      document.querySelectorAll('.sidebar-nav-item').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabId);
      });

      // Update Views — toggle rather than looping twice
      document.querySelectorAll('.tab-view').forEach(view => {
        view.classList.toggle('active', view.id === `view-${tabId}`);
      });

      // View Specific Actions
      if (tabId === 'overview') {
        // Only initialize chart if it doesn't exist yet
        if (!bandwidthChartInstance) {
          initBandwidthChart();
        }
      } else if (tabId === 'libraries') {
        // Only re-fetch if not loaded yet; use force=true for manual refresh
        fetchLibraries(false);
      } else if (tabId === 'history') {
        fetchHistory();
      } else if (tabId === 'stats') {
        // Lazy-load stats once; subsequent visits use cached render
        fetchStatsTab(false);
      } else if (tabId === 'settings') {
        // Populating settings fields with current in-memory configs
        document.getElementById('settingsPlexUrl').value = plexUrl;
        document.getElementById('settingsPlexToken').value = plexToken;
        document.getElementById('settingsPollingInterval').value = pollingInterval;
      }
      // Persist last active tab
      localStorage.setItem('plexboardTab', tabId);
    }

    // Dark/Light Theme toggling
    function toggleTheme() {
      if (theme === 'dark') {
        document.body.classList.add('light-theme');
        theme = 'light';
      } else {
        document.body.classList.remove('light-theme');
        theme = 'dark';
      }
      // Persist theme preference
      localStorage.setItem('plexboardTheme', theme);
      updateThemeToggleIcon();
      
      // Re-render charts to match new colors if visible
      if (bandwidthChartInstance) {
        bandwidthChartInstance.destroy();
        bandwidthChartInstance = null;
        initBandwidthChart();
      }
      if (libraryChartInstance) {
        // Rebuild library chart
        renderLibraryChart();
      }
      // Rebuild stats charts if they exist
      if (_statsLoaded) {
        rebuildStatsCharts();
      }
    }

    function updateThemeToggleIcon() {
      const btn = document.getElementById('themeToggleBtn');
      if (theme === 'light') {
        btn.innerHTML = `
          <!-- SVG Sun Icon -->
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="5"></circle>
            <line x1="12" y1="1" x2="12" y2="3"></line>
            <line x1="12" y1="21" x2="12" y2="23"></line>
            <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
            <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
            <line x1="1" y1="12" x2="3" y2="12"></line>
            <line x1="21" y1="12" x2="23" y2="12"></line>
            <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
            <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
          </svg>
        `;
      } else {
        btn.innerHTML = `
          <!-- SVG Moon Icon -->
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
          </svg>
        `;
      }
    }

    // Avatar color hashing based on username — memoized to avoid re-hashing on every render
    function getAvatarColor(username) {
      if (!username) username = "Unknown";
      if (_avatarColorCache.has(username)) return _avatarColorCache.get(username);
      let hash = 0;
      for (let i = 0; i < username.length; i++) {
        hash = username.charCodeAt(i) + ((hash << 5) - hash);
      }
      const h = Math.abs(hash % 360);
      const color = `hsl(${h}, 62%, 45%)`;
      _avatarColorCache.set(username, color);
      return color;
    }

    // Time Format helpers — formatRelativeTime, formatDuration imported from ./utils.js

    // Fetch Utilities
    function getPlexHeaders() {
      return {
        'Accept': 'application/json',
        'X-Plex-Token': plexToken,
        'X-Plex-Client-Identifier': 'plexboard-webapp',
        'X-Plex-Product': 'PlexBoard',
        'X-Plex-Version': '1.0.0'
      };
    }

    // normalizePlatform imported from ./utils.js

    async function fetchDevices() {
      if (connectionStatus !== 'connected') return;
      try {
        const res = await fetch(`${plexUrl}/devices?X-Plex-Token=${plexToken}`, {
          headers: getPlexHeaders()
        });
        if (res.ok) {
          const data = await res.json();
          const devices = data.MediaContainer?.Device || [];
          _devicesMap = {};
          devices.forEach(d => {
            if (d.id !== undefined) {
              _devicesMap[d.id] = {
                name: d.name || 'Unknown Device',
                platform: normalizePlatform(d.platform, d.product, d.name)
              };
            }
          });
        }
      } catch (err) {
        console.error('Failed to fetch devices:', err);
      }
    }

    // Connect & Test Flow
    async function handleSetupSubmit(e) {
      e.preventDefault();
      
      const urlInput = document.getElementById('setupPlexUrl').value.trim();
      const tokenInput = document.getElementById('setupPlexToken').value.trim();
      const feedback = document.getElementById('setupFeedback');
      const corsNotice = document.getElementById('setupCorsNotice');
      const connectBtn = document.getElementById('btnSetupConnect');

      feedback.className = 'feedback-message';
      feedback.style.display = 'none';
      corsNotice.style.display = 'none';
      connectBtn.disabled = true;
      connectBtn.textContent = 'Connecting...';

      // Trim trailing slash on URL
      let formattedUrl = urlInput;
      if (formattedUrl.endsWith('/')) {
        formattedUrl = formattedUrl.slice(0, -1);
      }

      try {
        const testRes = await fetch(`${formattedUrl}/?X-Plex-Token=${tokenInput}`, {
          method: 'GET',
          headers: { 'Accept': 'application/json' }
        });

        if (testRes.status === 401) {
          throw new Error('401');
        } else if (!testRes.ok) {
          throw new Error('HTTP_ERROR');
        }

        const data = await testRes.json();
        
        // Save to localStorage
        localStorage.setItem('plexUrl', formattedUrl);
        localStorage.setItem('plexToken', tokenInput);

        // Setup successful: load configs
        plexUrl = formattedUrl;
        plexToken = tokenInput;
        serverName = data.MediaContainer.friendlyName || data.MediaContainer.title || 'Plex Server';
        serverVersion = data.MediaContainer.version || '0.0.0';
        connectionStatus = 'connected';

        // Update top bar details
        document.getElementById('topBarServerName').textContent = serverName;
        document.getElementById('topBarServerVersion').textContent = `v${serverVersion}`;
        document.getElementById('statusDot').className = 'status-dot green';
        document.getElementById('globalCorsWarning').style.display = 'none';

        hideSetupModal();
        
        // Trigger first fetch
        fetchLatestStats();
        // Load library details
        fetchLibraries();
        
      } catch (err) {
        console.error('Connection test failed:', err);
        feedback.style.display = 'block';
        feedback.classList.add('error');
        
        if (err.message === '401') {
          feedback.textContent = 'Invalid token. Please check and try again.';
        } else {
          feedback.textContent = 'Could not reach server. Verify URL/port & server state.';
          corsNotice.style.display = 'block';
        }
      } finally {
        connectBtn.disabled = false;
        connectBtn.textContent = 'Connect Server';
      }
    }

    // Testing configuration in Settings Tab
    async function testSettingsConnection() {
      const urlInput = document.getElementById('settingsPlexUrl').value.trim();
      const tokenInput = document.getElementById('settingsPlexToken').value.trim();
      const feedback = document.getElementById('settingsFeedback');
      
      feedback.className = 'feedback-message';
      feedback.style.display = 'none';

      let formattedUrl = urlInput;
      if (formattedUrl.endsWith('/')) {
        formattedUrl = formattedUrl.slice(0, -1);
      }

      try {
        const testRes = await fetch(`${formattedUrl}/?X-Plex-Token=${tokenInput}`, {
          method: 'GET',
          headers: { 'Accept': 'application/json' }
        });

        if (testRes.status === 401) {
          throw new Error('401');
        } else if (!testRes.ok) {
          throw new Error('HTTP_ERROR');
        }

        const data = await testRes.json();
        
        feedback.style.display = 'block';
        feedback.classList.add('success');
        feedback.textContent = `✓ Connected to ${data.MediaContainer.friendlyName || 'Plex'} (v${data.MediaContainer.version})`;

      } catch (err) {
        feedback.style.display = 'block';
        feedback.classList.add('error');
        if (err.message === '401') {
          feedback.textContent = 'Connection test failed: Invalid Plex Token.';
        } else {
          feedback.textContent = 'Connection test failed: Server unreachable or CORS blocked.';
        }
      }
    }

    // Saving configurations in Settings Tab
    function handleSettingsSave(e) {
      e.preventDefault();
      
      const urlInput = document.getElementById('settingsPlexUrl').value.trim();
      const tokenInput = document.getElementById('settingsPlexToken').value.trim();
      const feedback = document.getElementById('settingsFeedback');

      let formattedUrl = urlInput;
      if (formattedUrl.endsWith('/')) {
        formattedUrl = formattedUrl.slice(0, -1);
      }

      plexUrl = formattedUrl;
      plexToken = tokenInput;

      // Save to localStorage
      localStorage.setItem('plexUrl', formattedUrl);
      localStorage.setItem('plexToken', tokenInput);

      feedback.className = 'feedback-message success';
      feedback.style.display = 'block';
      feedback.textContent = 'Settings updated successfully.';

      // Perform a fresh poll
      fetchLatestStats();
      fetchLibraries();
    }

    // Disconnect Action
    function disconnectServer() {
      // Clear localStorage
      localStorage.removeItem('plexUrl');
      localStorage.removeItem('plexToken');
      localStorage.removeItem('plexUserToken');
      localStorage.removeItem('plexServerId');

      // Clean states
      plexUrl = '';
      plexToken = '';
      serverName = 'Offline';
      serverVersion = '0.0.0';
      connectionStatus = 'disconnected';
      _accountsMap = {};
      _accountsMapPromise = null;

      // Clear HTML outputs
      document.getElementById('topBarServerName').textContent = 'Server Name';
      document.getElementById('topBarServerVersion').textContent = 'v0.0.0';
      document.getElementById('statusDot').className = 'status-dot red';
      
      // Stop polling
      stopTimers();
      
      // Stop any active OAuth polling
      if (plexPollInterval) {
        clearInterval(plexPollInterval);
        plexPollInterval = null;
      }
      if (authPopup && !authPopup.closed) {
        authPopup.close();
      }

      // Reset Setup Modal UI to default
      document.getElementById('btnPlexLogin').disabled = false;
      document.getElementById('authProgress').style.display = 'none';
      document.getElementById('authCodeDisplay').style.display = 'none';
      document.getElementById('authCodeDisplay').textContent = '';
      document.getElementById('authManualLink').style.display = 'none';
      document.getElementById('serverSelectorSection').style.display = 'none';
      document.getElementById('plexAuthSection').style.display = 'flex';
      document.getElementById('setupForm').style.display = 'none';
      document.getElementById('setupFeedback').style.display = 'none';
      document.getElementById('setupFeedback').textContent = '';

      // Reset views back to overview active
      switchTab('overview');
      
      // Show setup modal
      showSetupModal();
    }

    // Timers Handling — merged into a single 1s interval to reduce timer overhead
    function startTimers() {
      stopTimers();
      if (connectionStatus !== 'connected') return;
      
      secondsSinceUpdate = 0;
      DOM.lastUpdatedText.textContent = 'Updated 0s ago';

      // Single interval that both increments the counter and fires data polls at the right cadence
      counterTimer = setInterval(() => {
        secondsSinceUpdate++;
        DOM.lastUpdatedText.textContent = `Updated ${secondsSinceUpdate}s ago`;

        if (pollingInterval > 0 && autoRefreshActive && secondsSinceUpdate % Math.round(pollingInterval / 1000) === 0) {
          fetchLatestStats();
        }
      }, 1000);
    }

    function stopTimers() {
      if (counterTimer) {
        clearInterval(counterTimer);
        counterTimer = null;
      }
      // statusPollTimer is no longer separate but keep cleanup for safety
      if (statusPollTimer) {
        clearInterval(statusPollTimer);
        statusPollTimer = null;
      }
    }

    function toggleAutoRefresh(checked) {
      autoRefreshActive = checked;
      if (checked) {
        startTimers();
      } else {
        stopTimers();
      }
    }

    function handlePollingIntervalChange(value) {
      pollingInterval = parseInt(value);
      if (connectionStatus === 'connected' && autoRefreshActive) {
        startTimers();
      }
    }

    // RENDER: Bandwidth Line Chart
    function initBandwidthChart() {
      const ctx = document.getElementById('bandwidthChart');
      if (!ctx) return;

      // Detect light mode configurations
      const isLight = document.body.classList.contains('light-theme');
      const gridColor = isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.05)';
      const labelColor = isLight ? '#666666' : '#888888';

      if (bandwidthChartInstance) {
        // Just update values if config matches
        bandwidthChartInstance.options.scales.x.grid.color = gridColor;
        bandwidthChartInstance.options.scales.y.grid.color = gridColor;
        bandwidthChartInstance.options.scales.x.ticks.color = labelColor;
        bandwidthChartInstance.options.scales.y.ticks.color = labelColor;
        bandwidthChartInstance.update();
        return;
      }

      bandwidthChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
          labels: bandwidthData.labels,
          datasets: [
            {
              label: 'LAN Bandwidth',
              data: bandwidthData.lan,
              borderColor: '#4caf7d', // Success Green
              backgroundColor: 'rgba(76, 175, 125, 0.05)',
              borderWidth: 2,
              tension: 0.3,
              fill: true,
              pointRadius: 0,
              pointHoverRadius: 4
            },
            {
              label: 'WAN Bandwidth',
              data: bandwidthData.wan,
              borderColor: '#e5a00d', // Plex Gold
              backgroundColor: 'rgba(229, 160, 13, 0.05)',
              borderWidth: 2,
              tension: 0.3,
              fill: true,
              pointRadius: 0,
              pointHoverRadius: 4
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false, // Performance optimize for high-frequency updates
          plugins: {
            legend: {
              display: true,
              labels: {
                color: labelColor,
                font: { family: "'Geist', 'Inter', sans-serif", size: 11 }
              }
            },
            tooltip: {
              mode: 'index',
              intersect: false,
              callbacks: {
                label: function(context) {
                  return `${context.dataset.label}: ${context.raw.toFixed(2)} Mbps`;
                }
              }
            }
          },
          scales: {
            x: {
              grid: { color: gridColor },
              ticks: {
                color: labelColor,
                maxRotation: 0,
                autoSkip: true,
                autoSkipPadding: 40,
                font: { family: "'Geist', 'Inter', sans-serif", size: 10 }
              }
            },
            y: {
              grid: { color: gridColor },
              ticks: {
                color: labelColor,
                font: { family: "'Geist', 'Inter', sans-serif", size: 10 }
              },
              title: {
                display: true,
                text: 'Mbps',
                color: labelColor,
                font: { family: "'Geist', 'Inter', sans-serif", size: 10 }
              },
              beginAtZero: true
            }
          }
        }
      });
    }

    // MAIN DATA FETCH: Sessions, Bandwidth calculations, and general overview updates
    async function fetchLatestStats() {
      if (connectionStatus !== 'connected') return;

      // Ensure accounts map is loaded for user name resolution
      await ensureAccountsMapLoaded();

      try {
        const res = await fetch(`${plexUrl}/status/sessions?X-Plex-Token=${plexToken}`, {
          headers: getPlexHeaders()
        });

        if (!res.ok) {
          if (res.status === 401) {
            connectionStatus = 'disconnected';
            DOM.statusDot.className = 'status-dot red';
            showSetupModal();
            return;
          }
          throw new Error('API_ERROR');
        }

        const data = await res.json();
        DOM.globalCorsWarning.style.display = 'none';
        DOM.statusDot.className = 'status-dot green';

        // Parse Active Streams & Playback status
        const sessions = data.MediaContainer.Metadata || [];
        const activeCount = sessions.length;
        
        let transcodeCount = 0;
        let totalLanBw = 0; // Kbps
        let totalWanBw = 0; // Kbps

        for (const session of sessions) {
          // Bandwidth accumulation
          const bw = session.Session ? parseInt(session.Session.bandwidth || 0) : 0;
          const isLocal = session.Session && session.Session.location === 'lan';
          if (isLocal) {
            totalLanBw += bw;
          } else {
            totalWanBw += bw;
          }

          // Transcoding check
          if (session.TranscodeSession) {
            const ts = session.TranscodeSession;
            if (ts.videoDecision === 'transcode' || ts.audioDecision === 'transcode') {
              transcodeCount++;
            }
          }
        }

        // 1. Update KPI Values on Overview page — only write DOM if values changed
        if (DOM.kpiActiveStreams.textContent !== String(activeCount)) {
          DOM.kpiActiveStreams.textContent = activeCount;
          DOM.kpiActiveStreams.classList.toggle('accented', activeCount > 0);
        }
        if (DOM.kpiTranscoding.textContent !== String(transcodeCount)) {
          DOM.kpiTranscoding.textContent = transcodeCount;
          DOM.kpiTranscoding.classList.toggle('warning', transcodeCount > 0);
        }
        if (DOM.kpiServerVersion.textContent !== serverVersion) {
          DOM.kpiServerVersion.textContent = serverVersion;
        }

        // 2. Append Live Bandwidth point
        const nowLabel = new Date().toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false
        });
        
        // Convert Kbps -> Mbps
        const lanMbps = parseFloat((totalLanBw / 1000).toFixed(2));
        const wanMbps = parseFloat((totalWanBw / 1000).toFixed(2));

        bandwidthData.labels.push(nowLabel);
        bandwidthData.lan.push(lanMbps);
        bandwidthData.wan.push(wanMbps);

        // Keep maximum points — splice is faster than 3 shifts for large arrays
        if (bandwidthData.labels.length > MAX_CHART_POINTS) {
          bandwidthData.labels.splice(0, bandwidthData.labels.length - MAX_CHART_POINTS);
          bandwidthData.lan.splice(0, bandwidthData.lan.length - MAX_CHART_POINTS);
          bandwidthData.wan.splice(0, bandwidthData.wan.length - MAX_CHART_POINTS);
        }

        // Refresh Chart rendering — only when overview tab is visible
        if (activeTab === 'overview') {
          if (!bandwidthChartInstance) {
            initBandwidthChart();
          } else {
            bandwidthChartInstance.update('none'); // silent update (no slide animations)
          }
        }

        // 3. Render Session views
        _allSessions = sessions;
        renderActiveSessions(filterSessions(sessions));

        // Start live progress interpolation for playing sessions
        startProgressInterpolation(sessions);
        
        // Reset count-up timer
        secondsSinceUpdate = 0;
        DOM.lastUpdatedText.textContent = 'Updated 0s ago';

      } catch (err) {
        console.error('Fetch stats failed:', err);
        DOM.statusDot.className = 'status-dot red';
        DOM.globalCorsWarning.style.display = 'block';
        startRetryCountdown();
      }
    }

    // Retry connection with countdown
    function startRetryCountdown() {
      if (_retryTimer) return; // already counting
      _retryCountdown = pollingInterval > 0 ? Math.round(pollingInterval / 1000) : 30;
      updateRetryLabel();
      _retryTimer = setInterval(() => {
        _retryCountdown--;
        updateRetryLabel();
        if (_retryCountdown <= 0) {
          clearInterval(_retryTimer);
          _retryTimer = null;
          DOM.retryCountdown.textContent = '';
        }
      }, 1000);
    }

    function updateRetryLabel() {
      DOM.retryCountdown.textContent = _retryCountdown > 0
        ? `Auto-retry in ${_retryCountdown}s`
        : '';
    }

    function retryConnection() {
      // Cancel existing countdown
      if (_retryTimer) { clearInterval(_retryTimer); _retryTimer = null; }
      DOM.retryCountdown.textContent = '';
      DOM.globalCorsWarning.style.display = 'none';
      fetchLatestStats();
    }

    // Filter sessions by search term
    function filterSessions(sessions) {
      if (!sessionSearchTerm) return sessions;
      const term = sessionSearchTerm.toLowerCase();
      return sessions.filter(s => {
        const user = resolveSessionUsername(s).toLowerCase();
        const device = (s.Player ? s.Player.title : '').toLowerCase();
        const title = (s.grandparentTitle || s.title || '').toLowerCase();
        return user.includes(term) || device.includes(term) || title.includes(term);
      });
    }

    function handleSessionSearch(value) {
      sessionSearchTerm = value.trim();
      renderActiveSessions(filterSessions(_allSessions));
    }

    // Live progress interpolation between API polls
    function startProgressInterpolation(sessions) {
      // Update trackers
      const now = performance.now();
      const activeKeys = new Set();

      for (const s of sessions) {
        const key = s.sessionKey || s.ratingKey;
        if (!key) continue;
        activeKeys.add(key);
        const paused = s.Player && s.Player.state === 'paused';
        _progressTrackers.set(key, {
          startOffset: s.viewOffset || 0,
          startTime: now,
          duration: s.duration || 0,
          paused
        });
      }

      // Remove stale trackers
      for (const k of _progressTrackers.keys()) {
        if (!activeKeys.has(k)) _progressTrackers.delete(k);
      }

      // Cancel any existing RAF loop
      if (_progressRafId) { cancelAnimationFrame(_progressRafId); _progressRafId = null; }
      if (_progressTrackers.size === 0) return;

      function tick() {
        const t = performance.now();
        let anyRunning = false;

        for (const [key, tracker] of _progressTrackers) {
          if (tracker.paused || tracker.duration === 0) continue;
          anyRunning = true;

          const elapsed = t - tracker.startTime; // ms
          const liveOffset = Math.min(tracker.startOffset + elapsed, tracker.duration);
          const pct = Math.min(100, (liveOffset / tracker.duration) * 100);

          // Update progress bar element if it exists in DOM
          const barEl = document.querySelector(`.session-progress-bar[data-session-key="${key}"]`);
          if (barEl) barEl.style.width = `${pct.toFixed(2)}%`;
        }

        if (anyRunning) _progressRafId = requestAnimationFrame(tick);
      }

      _progressRafId = requestAnimationFrame(tick);
    }

    // RENDER: Sessions views (Grid & Overview side mini-list)
    function renderActiveSessions(sessions) {
      const grid = DOM.sessionsGrid;
      const badge = DOM.sessionsCountBadge;
      const miniList = DOM.overviewMiniList;

      // Early-exit guard: if session IDs haven't changed, skip full DOM rebuild
      const newSessionIds = sessions.map(s => s.sessionKey || s.ratingKey).join(',');
      const sessionsChanged = newSessionIds !== _lastRenderedSessionIds;
      _lastRenderedSessionIds = newSessionIds;

      // Update badge
      badge.textContent = `${sessions.length} Active`;

      // 1. Overview Tab: Mini Panel
      if (sessions.length === 0) {
        miniList.innerHTML = `
          <div class="empty-state">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="5 3 19 12 5 21 5 3"></polygon>
            </svg>
            <span>No active streams</span>
          </div>
        `;
      } else {
        // Take top 3
        const top3 = sessions.slice(0, 3);
        miniList.innerHTML = top3.map(session => {
          const user = resolveSessionUsername(session);
          const userThumb = session.User ? session.User.thumb : '';
          const device = session.Player ? session.Player.title : 'Unknown Device';
          let titleStr = '';
          if (session.type === 'episode') {
            titleStr = `${session.grandparentTitle} - S${session.parentIndex}E${session.index}`;
          } else {
            titleStr = session.title;
          }
          return `
            <div class="mini-session-row">
              <div class="user-avatar" style="background-color: ${getAvatarColor(user)}; font-size: 11px; width: 24px; height: 24px;">
                ${userThumb ? `<img src="${userThumb}" alt="${user}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.style.display='none'; this.parentElement.textContent='${user.charAt(0)}';">` : user.charAt(0)}
              </div>
              <div class="mini-session-info">
                <div class="mini-session-title" title="${titleStr}">${titleStr}</div>
                <div class="mini-session-subtitle">${user} • ${device}</div>
              </div>
            </div>
          `;
        }).join('');
      }

      // 2. Full Sessions Page: Card Grid — skip rebuild if sessions haven't changed
      if (!sessionsChanged) return;

      if (sessions.length === 0) {
        grid.innerHTML = `
          <div class="empty-state" style="grid-column: 1 / -1;">
            <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="5 3 19 12 5 21 5 3"></polygon>
            </svg>
            <span>No active playback sessions found</span>
          </div>
        `;
        return;
      }

      grid.innerHTML = sessions.map(stream => {
        const username = resolveSessionUsername(stream);
        const userThumb = stream.User ? stream.User.thumb : '';
        const playerDevice = stream.Player ? stream.Player.title : 'Unknown Player';
        const mediaType = (stream.type || 'video').toUpperCase();
        
        // Progress formatting
        const viewOffset = stream.viewOffset || 0;
        const duration = stream.duration || 0;
        const progressPct = duration > 0 ? Math.round((viewOffset / duration) * 100) : 0;
        const currentStr = formatDuration(viewOffset, 'ms');
        const durationStr = formatDuration(duration, 'ms');

        // Titles Formatting
        let mainTitle = '';
        let subTitle = '';
        if (stream.type === 'episode') {
          mainTitle = stream.grandparentTitle || 'TV Show';
          subTitle = `S${String(stream.parentIndex || '').padStart(2, '0')} · E${String(stream.index || '').padStart(2, '0')} — ${stream.title || ''}`;
        } else if (stream.type === 'track') {
          mainTitle = stream.title || 'Track';
          subTitle = `${stream.grandparentTitle || 'Artist'} — ${stream.parentTitle || 'Album'}`;
        } else {
          mainTitle = stream.title || 'Movie';
          subTitle = stream.year ? `Movie · ${stream.year}` : 'Movie';
        }

        // Playback badges details
        const state = (stream.Player ? stream.Player.state : 'playing').toUpperCase();
        let stateClass = 'badge-success';
        if (state === 'PAUSED') stateClass = 'badge-warning';
        if (state === 'BUFFERING') stateClass = 'badge-info';

        let playbackMethod = 'DIRECT PLAY';
        let playbackMethodClass = 'badge-success';
        let codecDetails = '';

        if (stream.TranscodeSession) {
          const ts = stream.TranscodeSession;
          const isVideoTranscode = ts.videoDecision === 'transcode';
          const isAudioTranscode = ts.audioDecision === 'transcode';
          
          if (isVideoTranscode || isAudioTranscode) {
            playbackMethod = 'TRANSCODING';
            playbackMethodClass = 'badge-warning';
            
            let details = [];
            if (isVideoTranscode) {
              const fromCodec = stream.Media?.[0]?.videoCodec?.toUpperCase() || '';
              const toCodec = ts.videoCodec?.toUpperCase() || '';
              const toHeight = ts.height ? `${ts.height}p` : '';
              details.push(`Video: ${fromCodec} ➔ ${toCodec} (${toHeight})`);
            } else {
              details.push(`Video: Direct Stream (${stream.Media?.[0]?.videoCodec?.toUpperCase() || ''})`);
            }
            if (isAudioTranscode) {
              const fromAudio = stream.Media?.[0]?.audioCodec?.toUpperCase() || '';
              const toAudio = ts.audioCodec?.toUpperCase() || '';
              details.push(`Audio: ${fromAudio} ➔ ${toAudio}`);
            } else {
              details.push(`Audio: Direct Stream (${stream.Media?.[0]?.audioCodec?.toUpperCase() || ''})`);
            }
            if (ts.speed) {
              details.push(`Speed: ${parseFloat(ts.speed).toFixed(1)}x`);
            }
            codecDetails = details.join(' | ');
          } else {
            playbackMethod = 'DIRECT STREAM';
            playbackMethodClass = 'badge-info';
            codecDetails = `Remuxing Container | Video: Direct Stream | Audio: Direct Stream`;
          }
        } else {
          const vCodec = stream.Media?.[0]?.videoCodec?.toUpperCase() || '';
          const vRes = stream.Media?.[0]?.videoResolution ? `${stream.Media[0].videoResolution}p` : '';
          const aCodec = stream.Media?.[0]?.audioCodec?.toUpperCase() || '';
          codecDetails = `Video: Direct Play (${vCodec} ${vRes}) | Audio: Direct Play (${aCodec})`;
        }

        // Bandwidth
        const bwMbps = stream.Session ? (parseInt(stream.Session.bandwidth) / 1000).toFixed(1) : '0';

        // Thumbnails Setup
        const thumbPath = stream.thumb || stream.parentThumb || stream.grandparentThumb;
        let transcodedThumb = '';
        if (thumbPath) {
          transcodedThumb = `${plexUrl}/photo/:/transcode?url=${encodeURIComponent(thumbPath)}&width=300&height=300&minSize=1&X-Plex-Token=${plexToken}`;
        }

        return `
          <div class="session-card">
            <!-- User Info Bar -->
            <div class="session-user-bar">
              <div class="user-avatar" style="background-color: ${getAvatarColor(username)};">
                ${userThumb ? `<img src="${userThumb}" alt="${username}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.style.display='none'; this.parentElement.textContent='${username.charAt(0)}';">` : username.charAt(0)}
              </div>
              <div class="session-user-info">
                <div class="session-username" title="${username}">${username}</div>
                <div class="session-device" title="${playerDevice}">${playerDevice}</div>
              </div>
            </div>

            <!-- Media Cover image -->
            <div class="session-media-thumb-container">
              ${transcodedThumb ? `
                <img src="${transcodedThumb}" class="session-media-thumb" alt="${subTitle}">
              ` : `
                <div class="session-media-placeholder">
                  <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect>
                    <line x1="7" y1="2" x2="7" y2="22"></line>
                    <line x1="17" y1="2" x2="17" y2="22"></line>
                    <line x1="2" y1="12" x2="22" y2="12"></line>
                    <line x1="2" y1="7" x2="7" y2="7"></line>
                    <line x1="2" y1="17" x2="7" y2="17"></line>
                    <line x1="17" y1="17" x2="22" y2="17"></line>
                    <line x1="17" y1="7" x2="22" y2="7"></line>
                  </svg>
                </div>
              `}
              <div class="session-progress-overlay">
                <span>${currentStr} / ${durationStr}</span>
                <span class="stats-num">${progressPct}%</span>
              </div>
            </div>
            
            <div class="session-progress-bar-container">
              <div class="session-progress-bar" data-session-key="${stream.sessionKey || stream.ratingKey}" style="width: ${progressPct}%;"></div>
            </div>

            <!-- Details Content -->
            <div class="session-details">
              <div class="session-titles">
                <div class="session-main-title" title="${mainTitle}">${mainTitle}</div>
                <div class="session-sub-title" title="${subTitle}">${subTitle}</div>
              </div>

              <div class="session-badges">
                <span class="badge badge-info">${mediaType}</span>
                <span class="badge ${stateClass}">${state}</span>
                <span class="badge ${playbackMethodClass}">${playbackMethod}</span>
              </div>

              <div class="session-transcode-box">
                ${codecDetails}
              </div>

              <div class="session-stats">
                <span>Bandwidth: <strong class="stats-num" style="color: var(--text-primary);">${bwMbps} Mbps</strong></span>
              </div>
            </div>
          </div>
        `;
      }).join('');
    }

    // SECTION 3 DATA: Libraries list & refreshes
    // force=true bypasses the cache and always re-fetches from server
    async function fetchLibraries(force = false) {
      if (connectionStatus !== 'connected') return;
      if (!force && _librariesLoaded) return; // Skip if already loaded and not forced

      const grid = DOM.librariesGrid;
      // Show Skeleton layout
      grid.innerHTML = Array(3).fill(0).map(() => `
        <div class="library-card skeleton-pulse" style="height: 160px; border: 1px solid var(--border);"></div>
      `).join('');

      try {
        const res = await fetch(`${plexUrl}/library/sections?X-Plex-Token=${plexToken}`, {
          headers: getPlexHeaders()
        });

        if (!res.ok) throw new Error('API_ERROR');
        const data = await res.json();

        const libraries = data.MediaContainer.Directory || [];
        librariesCache = libraries;
        _librariesLoaded = true;
        
        // Update general overview count
        DOM.kpiLibraries.textContent = libraries.length;

        // Render library cards
        let cardsHtml = libraries.map(lib => {
          let emoji = '📁';
          if (lib.type === 'movie') emoji = '🎬';
          if (lib.type === 'show') emoji = '📺';
          if (lib.type === 'artist') emoji = '🎵';
          if (lib.type === 'photo') emoji = '📷';

          const scannedText = formatRelativeTime(lib.scannedAt);

          return `
            <div class="library-card" id="lib-card-${lib.key}">
              <div class="library-card-header">
                <div class="library-icon">${emoji}</div>
                <div class="library-card-info">
                  <div class="library-name" title="${lib.title}">${lib.title}</div>
                  <div class="library-type">${lib.type} Library</div>
                </div>
              </div>
              <div class="library-card-stats">
                <span>Items: <strong id="lib-count-${lib.key}" class="stats-num">Loading...</strong></span>
                <span>Last Scanned: <strong class="stats-num">${scannedText}</strong></span>
              </div>
              <div class="library-card-actions">
                <button class="btn-secondary btn-full-width" id="btn-scan-${lib.key}" onclick="scanLibrary('${lib.key}')">
                  Scan Library
                </button>
              </div>
            </div>
          `;
        }).join('');

        if (libraries.length > 0) {
          let latestScannedAt = 0;
          libraries.forEach(lib => {
            if (lib.scannedAt && lib.scannedAt > latestScannedAt) {
              latestScannedAt = lib.scannedAt;
            }
          });
          const allScannedText = latestScannedAt > 0 ? formatRelativeTime(latestScannedAt) : 'Never';

          cardsHtml += `
            <div class="library-card" id="lib-card-all">
              <div class="library-card-header">
                <div class="library-icon" style="color: var(--accent);">📚</div>
                <div class="library-card-info">
                  <div class="library-name" title="All Libraries">All Libraries</div>
                  <div class="library-type">Total: ${libraries.length} Libraries</div>
                </div>
              </div>
              <div class="library-card-stats">
                <span>Items: <strong id="lib-count-all" class="stats-num">Loading...</strong></span>
                <span>Last Scanned: <strong id="lib-scanned-all" class="stats-num">${allScannedText}</strong></span>
              </div>
              <div class="library-card-actions">
                <button class="btn-primary btn-full-width" id="btn-scan-all" onclick="scanAllLibraries()">
                  Scan All Libraries
                </button>
              </div>
            </div>
          `;
        }

        grid.innerHTML = cardsHtml;

        // Trigger item count query for each library asynchronously
        // Track how many counts remain so we render the chart only once at the end
        _pendingLibraryCounts = libraries.length;
        libraries.forEach(lib => {
          fetchLibraryCount(lib.key);
        });

      } catch (err) {
        console.error('Fetch libraries failed:', err);
        grid.innerHTML = `
          <div class="empty-state" style="grid-column: 1 / -1;">
            <span>Failed to load libraries. Server unreachable.</span>
          </div>
        `;
      }
    }

    // Counter for pending library count fetches — used to render chart exactly once
    let _pendingLibraryCounts = 0;

    // Secondary fetch for item counts in each library section
    async function fetchLibraryCount(id) {
      try {
        const res = await fetch(`${plexUrl}/library/sections/${id}/all?X-Plex-Container-Start=0&X-Plex-Container-Size=0&X-Plex-Token=${plexToken}`, {
          headers: getPlexHeaders()
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        
        const totalItems = data.MediaContainer.totalSize || data.MediaContainer.size || 0;
        const countSpan = document.getElementById(`lib-count-${id}`);
        if (countSpan) {
          countSpan.textContent = totalItems.toLocaleString();
        }

        // Cache count in library object for chart rendering
        const libObj = librariesCache.find(l => l.key === id);
        if (libObj) {
          libObj.itemCount = totalItems;
        }

        updateAllLibrariesCount();

        // Only render chart once all library counts have arrived
        _pendingLibraryCounts = Math.max(0, _pendingLibraryCounts - 1);
        if (_pendingLibraryCounts === 0) {
          renderLibraryChart();
        }

      } catch (err) {
        console.error(`Fetch library ${id} size failed:`, err);
        const countSpan = document.getElementById(`lib-count-${id}`);
        if (countSpan) countSpan.textContent = 'Error';
        updateAllLibrariesCount();
        _pendingLibraryCounts = Math.max(0, _pendingLibraryCounts - 1);
        if (_pendingLibraryCounts === 0) {
          renderLibraryChart();
        }
      }
    }

    // Update the total item count across all libraries
    function updateAllLibrariesCount() {
      if (!librariesCache || librariesCache.length === 0) return;
      
      let total = 0;
      let anyLoading = false;
      let anyError = false;
      
      librariesCache.forEach(lib => {
        if (lib.itemCount === undefined) {
          const countSpan = document.getElementById(`lib-count-${lib.key}`);
          if (countSpan && countSpan.textContent === 'Error') {
            anyError = true;
          } else {
            anyLoading = true;
          }
        } else {
          total += lib.itemCount;
        }
      });

      const totalSpan = document.getElementById('lib-count-all');
      if (totalSpan) {
        if (anyLoading) {
          totalSpan.textContent = total > 0 ? `${total.toLocaleString()}...` : 'Loading...';
        } else if (anyError && total === 0) {
          totalSpan.textContent = 'Error';
        } else {
          totalSpan.textContent = total.toLocaleString();
        }
      }
    }

    // Refresh Library scan trigger
    async function scanLibrary(id) {
      const btn = document.getElementById(`btn-scan-${id}`);
      const oldText = btn.textContent;
      
      btn.disabled = true;
      btn.textContent = 'Scanning...';

      try {
        // Plex supports GET to /library/sections/{id}/refresh
        const res = await fetch(`${plexUrl}/library/sections/${id}/refresh?X-Plex-Token=${plexToken}`, {
          method: 'GET',
          headers: getPlexHeaders()
        });

        if (!res.ok) throw new Error();

        // Keep disabled for 4s as visual feedback
        setTimeout(() => {
          btn.disabled = false;
          btn.textContent = oldText;
          _librariesLoaded = false; // Invalidate cache so next visit re-fetches
          fetchLibraries(true); // Force refresh state
        }, 4000);

      } catch (err) {
        console.error('Scan library failed:', err);
        btn.textContent = 'Failed';
        setTimeout(() => {
          btn.disabled = false;
          btn.textContent = oldText;
        }, 2000);
      }
    }

    // Scan all libraries simultaneously
    async function scanAllLibraries() {
      if (!librariesCache || librariesCache.length === 0) return;

      const btn = document.getElementById('btn-scan-all');
      const oldText = btn.textContent;
      
      btn.disabled = true;
      btn.textContent = 'Scanning All...';

      // Temporarily disable and update individual buttons for feedback
      librariesCache.forEach(lib => {
        const libBtn = document.getElementById(`btn-scan-${lib.key}`);
        if (libBtn && !libBtn.disabled) {
          libBtn.disabled = true;
          libBtn.textContent = 'Scanning...';
        }
      });

      try {
        // Fire scan requests for all libraries in parallel
        const promises = librariesCache.map(lib => 
          fetch(`${plexUrl}/library/sections/${lib.key}/refresh?X-Plex-Token=${plexToken}`, {
            method: 'GET',
            headers: getPlexHeaders()
          }).catch(err => {
            console.error(`Scan library ${lib.key} failed in scanAll:`, err);
            return { ok: false };
          })
        );

        await Promise.all(promises);

        // Keep disabled for 4s as visual feedback
        setTimeout(() => {
          btn.disabled = false;
          btn.textContent = oldText;
          
          librariesCache.forEach(lib => {
            const libBtn = document.getElementById(`btn-scan-${lib.key}`);
            if (libBtn) {
              libBtn.disabled = false;
              libBtn.textContent = 'Scan Library';
            }
          });
          
          _librariesLoaded = false; // Invalidate cache
          fetchLibraries(true); // Force refresh state to update scan times
        }, 4000);

      } catch (err) {
        console.error('Scan all libraries failed:', err);
        btn.textContent = 'Failed';
        setTimeout(() => {
          btn.disabled = false;
          btn.textContent = oldText;
          
          librariesCache.forEach(lib => {
            const libBtn = document.getElementById(`btn-scan-${lib.key}`);
            if (libBtn) {
              libBtn.disabled = false;
              libBtn.textContent = 'Scan Library';
            }
          });
        }, 2000);
      }
    }

    // RENDER: Library Chart (Bar Chart)
    function renderLibraryChart() {
      const ctx = document.getElementById('libraryChart');
      if (!ctx) return;

      const isLight = document.body.classList.contains('light-theme');
      const gridColor = isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.05)';
      const labelColor = isLight ? '#666666' : '#888888';

      // Gather labels and data
      const chartLabels = [];
      const chartData = [];

      librariesCache.forEach(lib => {
        if (lib.itemCount !== undefined) {
          chartLabels.push(lib.title);
          chartData.push(lib.itemCount);
        }
      });

      if (chartLabels.length === 0) return;

      // Update chart in-place if it already exists (avoids a full destroy+recreate cycle)
      if (libraryChartInstance) {
        libraryChartInstance.data.labels = chartLabels;
        libraryChartInstance.data.datasets[0].data = chartData;
        libraryChartInstance.options.scales.x.grid.color = gridColor;
        libraryChartInstance.options.scales.x.ticks.color = labelColor;
        libraryChartInstance.options.scales.y.ticks.color = labelColor;
        libraryChartInstance.update();
        return;
      }

      libraryChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: chartLabels,
          datasets: [{
            label: 'Total Items',
            data: chartData,
            backgroundColor: '#e5a00d', // Plex Gold
            borderWidth: 0,
            borderRadius: 4
          }]
        },
        options: {
          indexAxis: 'y', // Horizontal bars
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: function(context) {
                  return `Items: ${context.raw.toLocaleString()}`;
                }
              }
            }
          },
          scales: {
            x: {
              grid: { color: gridColor },
              ticks: {
                color: labelColor,
                font: { family: "'Geist', 'Inter', sans-serif", size: 10 }
              }
            },
            y: {
              grid: { display: false },
              ticks: {
                color: labelColor,
                font: { family: "'Geist', 'Inter', sans-serif", size: 11 }
              }
            }
          }
        }
      });
    }

    // SECTION 4 DATA: Watch History loading

    async function fetchAccountsMap() {
      const tempMap = {};

      // Step 1: build map from /accounts — gives Plex usernames for all accounts.
      // id=0 has name="" (pre-Home unattributed records) so we skip it in the loop.
      try {
        const res = await fetch(`${plexUrl}/accounts?X-Plex-Token=${plexToken}`, {
          headers: getPlexHeaders()
        });
        if (res.ok) {
          const data = await res.json();
          const accounts = data.MediaContainer?.Account || [];
          accounts.forEach(a => {
            if (a.id !== undefined && a.name) {
              tempMap[String(a.id)] = a.name;
            }
          });
        }
      } catch (_) {}

      // Step 2: get the owner's friendly display name from plex.tv API.
      // Under Plex Home, /accounts returns the admin's username (e.g. "radowing").
      // Fetching the user endpoint from plex.tv gives the friendly name (e.g. "Radow").
      try {
        const userRes = await fetch(`https://plex.tv/api/v2/user?X-Plex-Token=${plexToken}`, {
          headers: getPlexHeaders()
        });
        if (userRes.ok) {
          const userData = await userRes.json();
          const friendlyName = userData?.friendly_name || userData?.title || userData?.username;
          if (friendlyName) {
            tempMap['1'] = friendlyName;
          }
        }
      } catch (_) {}

      // Step 3: map accountID=0 → owner so old pre-Home records don't create
      // a phantom "User 0" / separate bucket in stats
      const ownerName = tempMap['1'];
      if (ownerName) {
        tempMap['0'] = ownerName;
        _statsAdminUsername = ownerName;
      } else {
        _statsAdminUsername = serverName || 'Owner';
        tempMap['1'] = _statsAdminUsername;
        tempMap['0'] = _statsAdminUsername;
      }

      _accountsMap = tempMap;
    }

    function ensureAccountsMapLoaded() {
      if (!_accountsMapPromise) {
        _accountsMapPromise = fetchAccountsMap();
      }
      return _accountsMapPromise;
    }


    function resolveAccountName(row) {
      if (row.accountID !== undefined) {
        return _accountsMap[String(row.accountID)] || `Account ${row.accountID}`;
      }
      return _statsAdminUsername || 'Unknown';
    }

    // Resolve an active session to a display name.
    function resolveSessionUsername(session) {
      if (session.User && session.User.id !== undefined) {
        return _accountsMap[String(session.User.id)] || session.User.title;
      }
      return session.User ? session.User.title : 'Local';
    }



    async function fetchHistory() {
      if (connectionStatus !== 'connected') return;

      // Refresh registered devices list
      await fetchDevices();

      // Build accountID -> name map from plex.tv (once per session)
      await ensureAccountsMapLoaded();

      const tbody = document.getElementById('historyTableBody');
      
      // Render pulsing skeleton rows
      tbody.innerHTML = Array(5).fill(0).map(() => `
        <tr>
          <td colspan="6"><div class="skeleton-pulse skeleton-row"></div></td>
        </tr>
      `).join('');

      try {
        // Query history
        const start = (historyPage - 1) * HISTORY_LIMIT;
        const res = await fetch(`${plexUrl}/status/sessions/history/all?sort=viewedAt:desc&X-Plex-Container-Start=${start}&X-Plex-Container-Size=${HISTORY_LIMIT}&X-Plex-Token=${plexToken}`, {
          headers: getPlexHeaders()
        });

        if (!res.ok) throw new Error('API_ERROR');
        const data = await res.json();

        historyCached = data.MediaContainer.Metadata || [];
        
        // Retrieve total history elements
        historyTotalCount = parseInt(data.MediaContainer.totalSize || historyCached.length);

        // Fetch missing durations for the current page batch
        const ratingKeys = historyCached.map(h => h.ratingKey);
        await fetchMissingDurations(ratingKeys);

        // Scan for all unique users to populate dropdown
        historyCached.forEach(h => {
          const name = resolveAccountName(h);
          historyUsersSet.add(name);
        });
        updateHistoryUserFilterOptions();

        // Perform filter and render
        applyHistoryFiltersAndRender();

      } catch (err) {
        console.error('Fetch watch history failed:', err);
        tbody.innerHTML = `
          <tr>
            <td colspan="6" style="text-align: center; color: var(--error); padding: 30px;">
              Failed to load watch history. Check connection.
            </td>
          </tr>
        `;
      }
    }

    function updateHistoryUserFilterOptions() {
      // Skip rebuild if user set hasn't changed — avoids forcing a DOM re-render
      if (historyUsersSet.size === _lastHistoryUserSetSize) return;
      _lastHistoryUserSetSize = historyUsersSet.size;

      const dropdown = DOM.historyUserFilter;
      const currentValue = dropdown.value;
      
      // Build options string in one pass — faster than incrementally appending to innerHTML
      const optionsHtml = ['<option value="">All Users</option>'];
      historyUsersSet.forEach(user => {
        optionsHtml.push(`<option value="${user}">${user}</option>`);
      });
      dropdown.innerHTML = optionsHtml.join('');

      // Restore selected value if present
      if (historyUsersSet.has(currentValue)) {
        dropdown.value = currentValue;
      }
    }

    function handleHistoryUserFilter(value) {
      currentHistoryUserFilter = value;
      // Reset to page 1 on filter
      historyPage = 1;
      applyHistoryFiltersAndRender();
    }

    function applyHistoryFiltersAndRender() {
      const tbody = DOM.historyTableBody;
      
      // Perform local user filtering
      if (currentHistoryUserFilter) {
        filteredHistory = historyCached.filter(h => resolveAccountName(h) === currentHistoryUserFilter);
      } else {
        filteredHistory = historyCached;
      }

      // If empty
      if (filteredHistory.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="5" style="text-align: center; color: var(--text-muted); padding: 40px;">
              No watch history records match the criteria.
            </td>
          </tr>
        `;
        DOM.btnPrevHistory.disabled = true;
        DOM.btnNextHistory.disabled = true;
        DOM.historyPagLabel.textContent = 'Page 1';
        return;
      }

      // Render items
      tbody.innerHTML = filteredHistory.map(row => {
        // Thumbnail
        const thumbPath = row.thumb;
        let transcodedThumb = '';
        if (thumbPath) {
          transcodedThumb = `${plexUrl}/photo/:/transcode?url=${encodeURIComponent(thumbPath)}&width=100&height=60&minSize=1&X-Plex-Token=${plexToken}`;
        }

        // Titles
        let mainTitle = '';
        let subTitle = '';
        if (row.type === 'episode') {
          mainTitle = row.grandparentTitle || 'TV Show';
          subTitle = `S${String(row.parentIndex || '').padStart(2, '0')} · E${String(row.index || '').padStart(2, '0')} — ${row.title || ''}`;
        } else if (row.type === 'track') {
          mainTitle = row.title || 'Track';
          subTitle = `${row.grandparentTitle || 'Artist'} — ${row.parentTitle || 'Album'}`;
        } else {
          mainTitle = row.title || 'Movie';
          subTitle = row.year ? `Movie · ${row.year}` : 'Movie';
        }

        const dateStr = formatRelativeTime(row.viewedAt);
        const durSec = getItemDuration(row);
        const hasRealDur = (row.duration && row.duration > 0) || (row.ratingKey && typeof _durationCache[row.ratingKey] === 'number');
        const durationStr = hasRealDur ? formatDuration(durSec, 'sec') : `~${formatDuration(durSec, 'sec')}`;
        const user = resolveAccountName(row);
        const deviceObj = _devicesMap[row.deviceID];
        const device = deviceObj ? (deviceObj.name || 'Unknown Player') : (row.device || 'Unknown Player');

        return `
          <tr>
            <td>
              <div class="history-thumb-cell">
                ${transcodedThumb ? `<img src="${transcodedThumb}" class="history-thumb" alt="Cover">` : `
                  <div style="background-color: var(--bg-surface-elevated); width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;">🎬</div>
                `}
              </div>
            </td>
            <td>
              <div class="history-title-cell">
                <span class="history-title-main" title="${mainTitle}">${mainTitle}</span>
                <span class="history-title-sub" title="${subTitle}">${subTitle}</span>
              </div>
            </td>
            <td>${user}</td>
            <td class="stats-num">${dateStr}</td>
            <td class="stats-num">${durationStr}</td>
            <td title="${device}">${device}</td>
          </tr>
        `;
      }).join('');

      // Update Pagination Controls
      DOM.historyPagLabel.textContent = `Page ${historyPage}`;
      DOM.btnPrevHistory.disabled = historyPage === 1;
      
      // If we filtered locally, we might have fewer rows, disable Next
      // If not filtered, check if there's more pages on server
      if (currentHistoryUserFilter) {
        DOM.btnNextHistory.disabled = true; // Limited to loaded batch
      } else {
        const hasMore = (historyPage * HISTORY_LIMIT) < historyTotalCount;
        DOM.btnNextHistory.disabled = !hasMore;
      }
    }

    function changeHistoryPage(direction) {
      historyPage += direction;
      fetchHistory();
    }

    // Export visible history as CSV
    function exportHistoryCSV() {
      const rows = filteredHistory.length > 0 ? filteredHistory : historyCached;
      if (rows.length === 0) return;

      const headers = ['Title', 'Subtitle', 'User', 'Date Watched', 'Duration (min)', 'Device'];
      const csvLines = [headers.join(',')];

      rows.forEach(row => {
        let mainTitle = row.title || '';
        let subTitle = '';
        if (row.type === 'episode') {
          mainTitle = row.grandparentTitle || 'TV Show';
          subTitle = `S${String(row.parentIndex || '').padStart(2,'0')}E${String(row.index || '').padStart(2,'0')} - ${row.title || ''}`;
        } else if (row.type === 'track') {
          subTitle = `${row.grandparentTitle || ''} - ${row.parentTitle || ''}`;
        } else {
          subTitle = row.year ? `Movie (${row.year})` : 'Movie';
        }

        const dateStr = row.viewedAt ? new Date(row.viewedAt * 1000).toLocaleString() : '';
        const durSec = getItemDuration(row);
        const durationMin = (durSec / 60).toFixed(1);
        const user = resolveAccountName(row);
        const deviceObj = _devicesMap[row.deviceID];
        const device = deviceObj ? (deviceObj.name || '') : (row.device || '');

        // Escape commas and quotes
        const escape = v => `"${String(v).replace(/"/g, '""')}"`;
        csvLines.push([mainTitle, subTitle, user, dateStr, durationMin, device].map(escape).join(','));
      });

      const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `plexboard-history-${new Date().toISOString().slice(0,10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    // ── STATS TAB LOGIC ────────────────────────────────────────────────────────

    // Fetch last-30-days history (all pages), aggregate, render
    async function fetchStatsTab(force = false) {
      if (connectionStatus !== 'connected') return;
      if (!force && _statsLoaded) return; // Use cached render unless forced

      // Refresh registered devices list
      await fetchDevices();

      const overlay  = document.getElementById('statsLoadingOverlay');
      const errBanner = document.getElementById('statsErrorBanner');
      overlay.style.display = 'flex';
      errBanner.style.display = 'none';

      // ── Resolve account names (owner + all home users) ─────────────────────
      // Reuses the shared _accountsMap cache populated by fetchAccountsMap().
      await ensureAccountsMapLoaded();

      // Cutoff timestamp: 30 days ago in epoch seconds
      const cutoffSec = Math.floor(Date.now() / 1000) - STATS_DAYS * 86400;

      try {
        // Paginate: fetch up to 500 records at a time until we've gone past 30 days
        let allHistory = [];
        let start = 0;
        const pageSize = 500;
        let totalSize = Infinity;

        while (start < totalSize) {
          const res = await fetch(
            `${plexUrl}/status/sessions/history/all?sort=viewedAt:desc&X-Plex-Container-Start=${start}&X-Plex-Container-Size=${pageSize}&X-Plex-Token=${plexToken}`,
            { headers: getPlexHeaders() }
          );
          if (!res.ok) throw new Error('API_ERROR');
          const data = await res.json();
          const mc = data.MediaContainer;
          totalSize = parseInt(mc.totalSize || mc.size || 0);
          const records = mc.Metadata || [];
          if (records.length === 0) break;

          // Stop once we've gone past our 30-day cutoff
          const oldest = records[records.length - 1];
          allHistory = allHistory.concat(records);
          if (oldest.viewedAt && oldest.viewedAt < cutoffSec) break;

          start += pageSize;
        }

        // Filter to exactly 30 days
        const history = allHistory.filter(r => r.viewedAt && r.viewedAt >= cutoffSec);

        // Fetch missing durations for all history items in the last 30 days
        const statsRatingKeys = history.map(h => h.ratingKey);
        await fetchMissingDurations(statsRatingKeys);

        // ── Aggregate ─────────────────────────────────────────────────────────
        const totalPlays = history.length;
        let totalDurationSec = 0;
        const userPlays    = {}; // user -> { plays, durationSec }
        const titlePlays   = {}; // ratingKey -> { title, type, plays }
        const contentType  = { movie: 0, episode: 0, track: 0, other: 0 };
        const playMethod   = { direct: 0, stream: 0, transcode: 0 };
        const dayBuckets   = {}; // 'YYYY-MM-DD' -> count
        const dayDuration  = {}; // 'YYYY-MM-DD' -> total sec (for avg duration trend)
        const hourBuckets  = new Array(24).fill(0); // plays per hour 0-23
        const platformCounts = {}; // platform string -> count
        const uniqueTitles = new Set();

        // Pre-build 30 day labels in order
        const dayLabels = [];
        const dayCounts = [];
        for (let i = STATS_DAYS - 1; i >= 0; i--) {
          const d = new Date();
          d.setDate(d.getDate() - i);
          const key = d.toISOString().slice(0, 10);
          dayLabels.push(d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
          dayBuckets[key] = 0;
        }

        for (const r of history) {
          const durSec = getItemDuration(r);
          totalDurationSec += durSec;

          // Users — resolve via accountID map for all home profiles
          const user = resolveAccountName(r);
          if (!userPlays[user]) userPlays[user] = { plays: 0, durationSec: 0 };
          userPlays[user].plays++;
          userPlays[user].durationSec += durSec;

          // Titles
          let titleKey = r.ratingKey || r.title || 'unknown';
          let displayTitle = r.title || 'Unknown';
          if (r.type === 'episode') {
            displayTitle = r.grandparentTitle || displayTitle;
            titleKey = r.grandparentRatingKey || r.grandparentTitle || titleKey;
          }
          if (!titlePlays[titleKey]) titlePlays[titleKey] = { title: displayTitle, type: r.type || 'other', plays: 0 };
          titlePlays[titleKey].plays++;
          uniqueTitles.add(titleKey);

          // Content type
          if (r.type === 'movie') contentType.movie++;
          else if (r.type === 'episode') contentType.episode++;
          else if (r.type === 'track') contentType.track++;
          else contentType.other++;

          // Playback method via TranscodeDecision field
          const td = (r.transcodeDecision || '').toLowerCase();
          if (td === 'transcode') playMethod.transcode++;
          else if (td === 'copy' || td === 'directstream') playMethod.stream++;
          else playMethod.direct++; // directplay or empty

          // Platform / device
          const deviceObj = _devicesMap[r.deviceID];
          const plat = deviceObj
            ? (deviceObj.platform || 'Unknown')
            : normalizePlatform(r.platform, r.player, r.device);
          platformCounts[plat] = (platformCounts[plat] || 0) + 1;

          // Day bucket + duration
          if (r.viewedAt) {
            const dateKey = new Date(r.viewedAt * 1000).toISOString().slice(0, 10);
            if (dayBuckets[dateKey] !== undefined) {
              dayBuckets[dateKey]++;
              dayDuration[dateKey] = (dayDuration[dateKey] || 0) + durSec;
            }
            // Hour bucket (local time)
            const hr = new Date(r.viewedAt * 1000).getHours();
            hourBuckets[hr]++;
          }
        }
        // Build ordered day counts + total watch time per day (in hours)
        const avgDurationPerDay = [];
        for (const key of Object.keys(dayBuckets)) {
          dayCounts.push(dayBuckets[key]);
          const totalSec = dayDuration[key] || 0;
          avgDurationPerDay.push(parseFloat((totalSec / 3600).toFixed(1)));
        }

        // Top users sorted by plays
        const topUsers = Object.entries(userPlays)
          .sort((a, b) => b[1].plays - a[1].plays)
          .slice(0, 7);

        // Top titles sorted by plays
        const topTitles = Object.values(titlePlays)
          .sort((a, b) => b.plays - a.plays)
          .slice(0, 10);

        // Top platforms sorted by plays
        const topPlatforms = Object.entries(platformCounts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6);

        // Avg daily plays
        const avgDaily = STATS_DAYS > 0 ? (totalPlays / STATS_DAYS).toFixed(1) : '0';

        // ── Render KPIs ───────────────────────────────────────────────────────
        document.getElementById('statsKpiPlays').textContent     = totalPlays.toLocaleString();
        document.getElementById('statsKpiWatchTime').textContent = formatStatsDuration(totalDurationSec);
        document.getElementById('statsKpiUsers').textContent     = Object.keys(userPlays).length;
        document.getElementById('statsKpiTitles').textContent    = uniqueTitles.size.toLocaleString();
        document.getElementById('statsKpiAvgDaily').textContent  = avgDaily;

        // ── Render charts ─────────────────────────────────────────────────────
        _statsAggregated = {
          dayLabels, dayCounts, topUsers, totalPlays,
          contentType, playMethod,
          avgDurationPerDay, hourBuckets, topTitles, topPlatforms
        };
        renderStatsCharts();



        // ── Render most-played titles list ────────────────────────────────────
        const tl = document.getElementById('statsTitlesList');
        if (topTitles.length === 0) {
          tl.innerHTML = `<div class="empty-state"><span>No data</span></div>`;
        } else {
          const maxTitlePlays = topTitles[0].plays;
          const typeIcon = { movie: '🎬', episode: '📺', track: '🎵', other: '📁' };
          tl.innerHTML = topTitles.map((t, i) => {
            const pct = maxTitlePlays > 0 ? Math.round((t.plays / maxTitlePlays) * 100) : 0;
            const icon = typeIcon[t.type] || '📁';
            return `
              <div class="stats-title-row">
                <span class="stats-title-rank">${i + 1}</span>
                <span class="stats-title-name" title="${t.title}">${t.title}</span>
                <span class="stats-title-type">${icon}</span>
                <div class="stats-title-bar-wrap"><div class="stats-title-bar" style="width:${pct}%"></div></div>
                <span class="stats-title-plays">${t.plays}×</span>
              </div>
            `;
          }).join('');
        }

        // ── Render heatmap ────────────────────────────────────────────────────
        renderStatsHeatmap(hourBuckets);

        _statsLoaded = true;
        overlay.style.display = 'none';

      } catch (err) {
        console.error('fetchStatsTab failed:', err);
        overlay.style.display = 'none';
        errBanner.style.display = 'block';
      }
    }

    // Cached aggregated data used for chart rebuilds on theme toggle
    let _statsAggregated = null;

    function renderStatsCharts() {
      if (!_statsAggregated) return;
      const { dayLabels, dayCounts, contentType, playMethod, totalPlays,
               avgDurationPerDay, topPlatforms } = _statsAggregated;

      const isLight     = document.body.classList.contains('light-theme');
      const gridColor   = isLight ? 'rgba(0,0,0,0.05)'   : 'rgba(255,255,255,0.05)';
      const labelColor  = isLight ? '#666666' : '#888888';
      const chartFont   = { family: "'Geist', 'Inter', sans-serif" };

      // --- Plays Over Time (bar chart) ---
      const playsCtx = document.getElementById('statsPlaysChart');
      if (playsCtx) {
        if (statsPlaysChartInstance) { statsPlaysChartInstance.destroy(); statsPlaysChartInstance = null; }
        statsPlaysChartInstance = new Chart(playsCtx, {
          type: 'bar',
          data: {
            labels: dayLabels,
            datasets: [{
              label: 'Plays',
              data: dayCounts,
              backgroundColor: 'rgba(229,160,13,0.75)',
              borderRadius: 4,
              borderSkipped: false
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  label: ctx => `${ctx.raw} play${ctx.raw !== 1 ? 's' : ''}`
                }
              }
            },
            scales: {
              x: {
                grid: { display: false },
                ticks: {
                  color: labelColor,
                  font: { ...chartFont, size: 10 },
                  maxRotation: 45,
                  autoSkip: true,
                  autoSkipPadding: 20
                }
              },
              y: {
                grid: { color: gridColor },
                ticks: { precision: 0, color: labelColor, font: { ...chartFont, size: 10 } },
                beginAtZero: true,
                grace: '10%'
              }
            }
          }
        });
      }


      // --- Content Type (doughnut) ---
      const typeCtx = document.getElementById('statsContentTypeChart');
      if (typeCtx) {
        if (statsContentTypeChartInstance) { statsContentTypeChartInstance.destroy(); statsContentTypeChartInstance = null; }
        const rawTypeLabels = ['Movies', 'TV Episodes', 'Music', 'Other'];
        const rawTypeData   = [contentType.movie, contentType.episode, contentType.track, contentType.other];
        const rawTypeColors = ['#e5a00d', '#4caf7d', '#9c6fe4', '#888888'];
        // Filter out zero entries for cleaner donut
        const typeLabels = [], typeData = [], typeColors = [];
        rawTypeLabels.forEach((l, i) => {
          if (rawTypeData[i] > 0) {
            typeLabels.push(l); typeData.push(rawTypeData[i]); typeColors.push(rawTypeColors[i]);
          }
        });
        if (typeData.length === 0) { typeLabels.push('No data'); typeData.push(1); typeColors.push('var(--divider)'); }
        statsContentTypeChartInstance = new Chart(typeCtx, {
          type: 'doughnut',
          data: {
            labels: typeLabels,
            datasets: [{ data: typeData, backgroundColor: typeColors, borderWidth: 0, hoverOffset: 6 }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '70%',
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  label: ctx => {
                    const val = ctx.raw;
                    const pct = totalPlays > 0 ? ((val / totalPlays) * 100).toFixed(1) : 0;
                    return `${ctx.label}: ${val} (${pct}%)`;
                  }
                }
              }
            }
          }
        });
        // Legend
        const legendEl = document.getElementById('statsContentLegend');
        if (legendEl) {
          legendEl.innerHTML = typeLabels.map((lbl, i) => {
            const val = typeData[i];
            const pct = totalPlays > 0 ? ((val / totalPlays) * 100).toFixed(1) : '0.0';
            return `
              <div class="stats-legend-item">
                <span class="stats-legend-dot" style="background:${typeColors[i]}"></span>
                <span class="stats-legend-label">${lbl}</span>
                <span class="stats-legend-val">${val} <span style="color:var(--text-muted);font-weight:400">(${pct}%)</span></span>
              </div>
            `;
          }).join('');
        }
      }
      // --- Daily Watch Time Trend (line chart) ---
      const durCtx = document.getElementById('statsAvgDurationChart');
      if (durCtx) {
        if (statsAvgDurationChartInstance) { statsAvgDurationChartInstance.destroy(); statsAvgDurationChartInstance = null; }
        statsAvgDurationChartInstance = new Chart(durCtx, {
          type: 'line',
          data: {
            labels: dayLabels,
            datasets: [{
              label: 'Watch Time (hours)',
              data: avgDurationPerDay,
              borderColor: '#9c6fe4',
              backgroundColor: 'rgba(156,111,228,0.08)',
              borderWidth: 2,
              tension: 0.35,
              fill: true,
              pointRadius: 0,
              pointHoverRadius: 4
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: { label: ctx => `${ctx.raw} hr${ctx.raw !== 1 ? 's' : ''}` }
              }
            },
            scales: {
              x: {
                grid: { display: false },
                ticks: { color: labelColor, font: { ...chartFont, size: 10 }, maxRotation: 45, autoSkip: true, autoSkipPadding: 20 }
              },
              y: {
                grid: { color: gridColor },
                ticks: { color: labelColor, font: { ...chartFont, size: 10 } },
                beginAtZero: true,
                grace: '10%'
              }
            }
          }
        });
      }

      // --- Platform breakdown (doughnut) ---
      const platCtx = document.getElementById('statsPlatformChart');
      if (platCtx && topPlatforms.length > 0) {
        if (statsPlatformChartInstance) { statsPlatformChartInstance.destroy(); statsPlatformChartInstance = null; }
        const platPalette = ['#e5a00d','#4caf7d','#9c6fe4','#e05252','#3b9dd2','#f0a500'];
        const platLabels = topPlatforms.map(([p]) => p);
        const platData   = topPlatforms.map(([, c]) => c);
        const platColors = platLabels.map((_, i) => platPalette[i % platPalette.length]);
        const platTotal  = platData.reduce((a, b) => a + b, 0);
        statsPlatformChartInstance = new Chart(platCtx, {
          type: 'doughnut',
          data: {
            labels: platLabels,
            datasets: [{ data: platData, backgroundColor: platColors, borderWidth: 0, hoverOffset: 6 }]
          },
          options: {
            responsive: true, maintainAspectRatio: false, cutout: '70%',
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  label: ctx => {
                    const pct = platTotal > 0 ? ((ctx.raw / platTotal) * 100).toFixed(1) : 0;
                    return `${ctx.label}: ${ctx.raw} (${pct}%)`;
                  }
                }
              }
            }
          }
        });
        const platLegEl = document.getElementById('statsPlatformLegend');
        if (platLegEl) {
          platLegEl.innerHTML = platLabels.map((lbl, i) => {
            const val = platData[i];
            const pct = platTotal > 0 ? ((val / platTotal) * 100).toFixed(1) : '0.0';
            return `
              <div class="stats-legend-item">
                <span class="stats-legend-dot" style="background:${platColors[i]}"></span>
                <span class="stats-legend-label">${lbl}</span>
                <span class="stats-legend-val">${val} <span style="color:var(--text-muted);font-weight:400">(${pct}%)</span></span>
              </div>`;
          }).join('');
        }
      }
    }

    // Render the 24-hour heatmap grid (pure DOM, no Chart.js)
    function renderStatsHeatmap(hourBuckets) {
      const container = document.getElementById('statsHeatmap');
      if (!container) return;
      const maxVal = Math.max(...hourBuckets, 1);
      const isLight = document.body.classList.contains('light-theme');
      container.innerHTML = hourBuckets.map((count, hr) => {
        const intensity = count / maxVal; // 0..1
        // Interpolate from neutral surface to Plex gold
        const alpha = isLight
          ? 0.08 + intensity * 0.82
          : 0.06 + intensity * 0.85;
        const bg = count === 0
          ? 'var(--divider)'
          : `rgba(229,160,13,${alpha.toFixed(2)})`;
        const label = `${hr === 0 ? '12' : hr > 12 ? hr - 12 : hr}${hr < 12 ? 'am' : 'pm'}: ${count} play${count !== 1 ? 's' : ''}`;
        return `<div class="stats-heatmap-cell" style="background:${bg}" title="${label}"></div>`;
      }).join('');
    }

    // Called on theme toggle — destroys and recreates charts with new palette
    function rebuildStatsCharts() {
      renderStatsCharts();
      if (_statsAggregated) renderStatsHeatmap(_statsAggregated.hourBuckets);
    }

    // formatStatsDuration imported from ./utils.js

    // ── END STATS TAB ─────────────────────────────────────────────────────────

    // Keyboard shortcuts: 1-6 for tabs, R to refresh
    function handleKeyboardShortcut(e) {
      // Don't fire if user is typing in an input/textarea
      const tag = document.activeElement ? document.activeElement.tagName : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      // Don't fire if a modifier key is held (except shift for legibility)
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const tabMap = { '1': 'overview', '2': 'sessions', '3': 'libraries', '4': 'history', '5': 'stats', '6': 'settings' };
      if (tabMap[e.key] && connectionStatus === 'connected') {
        e.preventDefault();
        switchTab(tabMap[e.key]);
        return;
      }
      if ((e.key === 'r' || e.key === 'R') && connectionStatus === 'connected') {
        e.preventDefault();
        fetchLatestStats();
      }
    }

// ── Service Worker Registration ───────────────────────────────────────────────
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js')
          .then(reg => console.log('[PWA] Service Worker registered:', reg.scope))
          .catch(err => console.error('[PWA] Service Worker registration failed:', err));
      });
    }

// ── iOS bfcache + display-mode fix ───────────────────────────────────────────
// iOS can restore a stale page snapshot from Safari into the PWA context
// (or vice versa), causing CSS env() safe-area values to be wrong for the
// current display mode. Forcing a reload when the page is restored from
// cache ensures env(safe-area-inset-bottom) etc. are recomputed fresh.
    // Mark <html> with the current display mode so CSS / JS can target it.
    if (window.navigator.standalone) {
      document.documentElement.classList.add('pwa-standalone');
    }

    // When iOS restores a page from its back-forward / page cache the
    // pageshow event fires with persisted === true. Reload so CSS
    // environment variables are recalculated for the correct context.
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) {
        console.log('[PWA] Page restored from bfcache — reloading to fix env() values');
        window.location.reload();
      }
    });

// ── Expose functions used by inline HTML event handlers (onclick/onsubmit/etc.) ─
// ES modules don't attach to window automatically. These assignments make the
// functions available to the HTML attribute handlers that call them by name.
window.loginWithPlex              = loginWithPlex;
window.connectToChosenServer      = connectToChosenServer;
window.toggleManualConnection     = toggleManualConnection;
window.handleSetupSubmit          = handleSetupSubmit;
window.switchTab                  = switchTab;
window.toggleTheme                = toggleTheme;
window.togglePasswordVisibility   = togglePasswordVisibility;
window.retryConnection            = retryConnection;
window.handleSessionSearch        = handleSessionSearch;
window.toggleAutoRefresh          = toggleAutoRefresh;
window.handleHistoryUserFilter    = handleHistoryUserFilter;
window.changeHistoryPage          = changeHistoryPage;
window.exportHistoryCSV           = exportHistoryCSV;
window.fetchStatsTab              = fetchStatsTab;
window.handleSettingsSave         = handleSettingsSave;
window.handlePollingIntervalChange = handlePollingIntervalChange;
window.testSettingsConnection     = testSettingsConnection;
window.disconnectServer           = disconnectServer;

