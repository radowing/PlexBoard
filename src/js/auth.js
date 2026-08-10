import { state } from './state.js';
import { setFeedbackMessage, switchTab } from './ui/core.js';
import { fetchLatestStats } from './ui/overview.js';
import { fetchLibraries } from './ui/libraries.js';
import { stopTimers } from './main.js'; // We'll move start/stop timers to main or somewhere

export function showSetupModal() {
  document.documentElement.classList.remove('auth-precheck');
  document.documentElement.classList.remove('fast-boot');
  document.getElementById('setupModal').style.display = 'flex';
  document.getElementById('app').style.display = 'none';
  stopTimers();
}

export function hideSetupModal() {
  document.getElementById('setupModal').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  // We'll call startTimers from main.js or export it
  import('./main.js').then(m => m.startTimers());
}

export function getOrCreateClientIdentifier() {
  let clientId = localStorage.getItem('plexClientIdentifier');
  if (!clientId) {
    const array = new Uint8Array(16);
    window.crypto.getRandomValues(array);
    clientId = Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('plexClientIdentifier', clientId);
  }
  return clientId;
}

export async function loginWithPlex() {
  const feedback = document.getElementById('setupFeedback');
  const progressDiv = document.getElementById('authProgress');
  const statusText = document.getElementById('authStatusText');
  const manualLink = document.getElementById('authManualLink');
  const linkUrl = document.getElementById('authLinkUrl');
  const btnPlexLogin = document.getElementById('btnPlexLogin');

  feedback.style.display = 'none';
  progressDiv.style.display = 'flex';
  statusText.textContent = 'Generating sign-in code...';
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
    state.currentPinId = pinData.id;
    const code = pinData.code;

    statusText.textContent = 'Authorize PlexBoard in the popup window.';

    const authUrl = `https://app.plex.tv/auth#?clientID=${clientId}&code=${code}&context%5Bdevice%5D%5Bproduct%5D=PlexBoard`;
    linkUrl.href = authUrl;
    manualLink.style.display = 'block';

    const width = 600;
    const height = 700;
    const left = (window.screen.width - width) / 2;
    const top = (window.screen.height - height) / 2;
    state.authPopup = window.open(authUrl, 'PlexAuth', `width=${width},height=${height},top=${top},left=${left}`);

    if (!state.authPopup || state.authPopup.closed || typeof state.authPopup.closed == 'undefined') {
      statusText.textContent = 'Popup blocked. Please click the link below to authorize:';
    }

    if (state.plexPollInterval) clearInterval(state.plexPollInterval);
    
    state.plexPollInterval = setInterval(async () => {
      try {
        const pollResponse = await fetch(`https://plex.tv/api/v2/pins/${state.currentPinId}`, {
          method: 'GET',
          headers: {
            'Accept': 'application/json',
            'X-Plex-Client-Identifier': clientId
          }
        });

        if (!pollResponse.ok) return;

        const pollData = await pollResponse.json();
        
        if (pollData.authToken) {
          clearInterval(state.plexPollInterval);
          state.plexPollInterval = null;
          
          if (state.authPopup && !state.authPopup.closed) {
            state.authPopup.close();
          }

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
    setFeedbackMessage(feedback, 'Failed to initiate Plex authentication. Try again or connect manually.', 'error');
    progressDiv.style.display = 'none';
    btnPlexLogin.disabled = false;
  }
}

export async function discoverAndSelectServer(userToken) {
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
    
    state.discoveredServers = resources.filter(res => res.provides && res.provides.split(',').includes('server'));

    if (state.discoveredServers.length === 0) {
      setFeedbackMessage(feedback, 'No Plex Media Servers found on your account. Verify your server is online.', 'error');
      progressDiv.style.display = 'none';
      btnPlexLogin.disabled = false;
      return;
    }

    progressDiv.style.display = 'none';

    if (state.discoveredServers.length === 1) {
      const singleServer = state.discoveredServers[0];
      statusText.textContent = `Connecting to ${singleServer.name}...`;
      progressDiv.style.display = 'flex';
      await attemptConnectToServer(singleServer);
    } else {
      serverSelect.innerHTML = '';
      state.discoveredServers.forEach((srv, index) => {
        const opt = document.createElement('option');
        opt.value = index;
        opt.textContent = `${srv.name} (v${srv.productVersion || 'Unknown'})` + (srv.owned ? '' : ' (Shared)');
        serverSelect.appendChild(opt);
      });
      serverSelectorSection.style.display = 'flex';
    }

  } catch (err) {
    console.error('Error discovering servers:', err);
    setFeedbackMessage(feedback, 'Failed to load servers. Check connection and try again.', 'error');
    progressDiv.style.display = 'none';
    btnPlexLogin.disabled = false;
  }
}

export async function connectToChosenServer() {
  const serverSelect = document.getElementById('serverSelect');
  const selectedIndex = serverSelect.value;
  const server = state.discoveredServers[selectedIndex];
  
  const serverSelectorSection = document.getElementById('serverSelectorSection');
  serverSelectorSection.style.display = 'none';
  
  const progressDiv = document.getElementById('authProgress');
  const statusText = document.getElementById('authStatusText');
  progressDiv.style.display = 'flex';
  statusText.textContent = `Connecting to ${server.name}...`;

  await attemptConnectToServer(server);
}

export async function attemptConnectToServer(server) {
  const feedback = document.getElementById('setupFeedback');
  const progressDiv = document.getElementById('authProgress');
  const serverSelectorSection = document.getElementById('serverSelectorSection');
  const btnPlexLogin = document.getElementById('btnPlexLogin');

  if (!server.connections || server.connections.length === 0) {
    setFeedbackMessage(feedback, `No network connections found for server "${server.name}".`, 'error');
    progressDiv.style.display = 'none';
    if (state.discoveredServers.length > 1) serverSelectorSection.style.display = 'flex';
    else btnPlexLogin.disabled = false;
    return;
  }

  const serverToken = server.accessToken || localStorage.getItem('plexUserToken');

  try {
    const workingUrl = await testServerConnections(server.connections, serverToken);
    
    if (!workingUrl) {
      throw new Error('All connections failed');
    }

    const testRes = await fetch(`${workingUrl}/?X-Plex-Token=${serverToken}`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' }
    });

    if (!testRes.ok) throw new Error('Verification failed');
    const data = await testRes.json();

    localStorage.setItem('plexUrl', workingUrl);
    localStorage.setItem('plexToken', serverToken);
    localStorage.setItem('plexServerId', server.clientIdentifier);
    
    state.serverName = data.MediaContainer.friendlyName || data.MediaContainer.title || server.name;
    state.serverVersion = data.MediaContainer.version || '0.0.0';
    
    localStorage.setItem('plexServerName', state.serverName);
    localStorage.setItem('plexServerVersion', state.serverVersion);
    
    state.plexUrl = workingUrl;
    state.plexToken = serverToken;
    state.connectionStatus = 'connected';

    document.getElementById('topBarServerName').textContent = state.serverName;
    document.getElementById('topBarServerVersion').textContent = `v${state.serverVersion}`;
    document.getElementById('statusDot').className = 'status-dot green';
    document.getElementById('globalCorsWarning').style.display = 'none';

    hideSetupModal();
    progressDiv.style.display = 'none';
    feedback.style.display = 'none';
    btnPlexLogin.disabled = false;

    fetchLatestStats();
    fetchLibraries();

  } catch (err) {
    console.error('Failed to connect:', err);
    setFeedbackMessage(feedback, `Could not reach "${server.name}". Check network or configure Allowed Origins in Plex Settings.`, 'error');
    progressDiv.style.display = 'none';
    
    if (state.discoveredServers.length > 1) {
      serverSelectorSection.style.display = 'flex';
    } else {
      btnPlexLogin.disabled = false;
    }
  }
}

export async function testServerConnections(connections, token) {
  const controller = new AbortController();
  const timeoutMs = 4000;
  
  const promises = connections.map(async (conn) => {
    const url = conn.uri;
    const testUrl = `${url}/?X-Plex-Token=${token}`;
    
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

export async function autoConnect(url, token, silent = false) {
  const feedback = document.getElementById('setupFeedback');
  if (!silent) {
    setFeedbackMessage(feedback, 'Auto-connecting to server...', 'success');
    const splashSub = document.getElementById('splashSubtitle');
    if (splashSub) {
      splashSub.textContent = 'Connecting to server...';
    }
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
    
    state.plexUrl = url;
    state.plexToken = token;
    state.serverName = data.MediaContainer.friendlyName || data.MediaContainer.title || 'Plex Server';
    state.serverVersion = data.MediaContainer.version || '0.0.0';
    state.connectionStatus = 'connected';

    document.getElementById('topBarServerName').textContent = state.serverName;
    document.getElementById('topBarServerVersion').textContent = `v${state.serverVersion}`;
    document.getElementById('statusDot').className = 'status-dot green';
    document.getElementById('globalCorsWarning').style.display = 'none';
    
    localStorage.setItem('plexServerName', state.serverName);
    localStorage.setItem('plexServerVersion', state.serverVersion);
    
    if (!silent) {
      hideSetupModal();
      feedback.style.display = 'none';
      fetchLatestStats();
      fetchLibraries();
    }
    
  } catch (err) {
    console.warn('Direct connection failed. Attempting connection recovery via Plex.tv...', err);
    
    const userToken = localStorage.getItem('plexUserToken');
    const serverId = localStorage.getItem('plexServerId');
    
    if (userToken && serverId) {
      setFeedbackMessage(feedback, 'Reconnecting to Plex Server...', 'success');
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
              localStorage.setItem('plexUrl', workingUrl);
              localStorage.setItem('plexToken', serverToken);
              
              state.plexUrl = workingUrl;
              state.plexToken = serverToken;
              
              const verificationRes = await fetch(`${workingUrl}/?X-Plex-Token=${serverToken}`, {
                method: 'GET',
                headers: { 'Accept': 'application/json' }
              });
              
              if (verificationRes.ok) {
                const data = await verificationRes.json();
                state.serverName = data.MediaContainer.friendlyName || data.MediaContainer.title || server.name;
                state.serverVersion = data.MediaContainer.version || '0.0.0';
                state.connectionStatus = 'connected';

                document.getElementById('topBarServerName').textContent = state.serverName;
                document.getElementById('topBarServerVersion').textContent = `v${state.serverVersion}`;
                document.getElementById('statusDot').className = 'status-dot green';
                document.getElementById('globalCorsWarning').style.display = 'none';

                hideSetupModal();
                feedback.style.display = 'none';
                fetchLatestStats();
                fetchLibraries();
                return; 
              }
            }
          }
        }
      } catch (recoveryErr) {
        console.error('Plex connection recovery failed:', recoveryErr);
      }
    }
    
    console.error('Auto connection failed completely:', err);
    setFeedbackMessage(feedback, 'Auto-connect failed. Verify credentials below.', 'error');
    showSetupModal();
  }
}

export function disconnectServer() {
  localStorage.removeItem('plexUrl');
  localStorage.removeItem('plexToken');
  localStorage.removeItem('plexUserToken');
  localStorage.removeItem('plexServerId');

  state.plexUrl = '';
  state.plexToken = '';
  state.serverName = 'Offline';
  state.serverVersion = '0.0.0';
  state.connectionStatus = 'disconnected';
  state.accountsMap = {};
  state.accountsMapPromise = null;

  document.getElementById('topBarServerName').textContent = 'Server Name';
  document.getElementById('topBarServerVersion').textContent = 'v0.0.0';
  document.getElementById('statusDot').className = 'status-dot red';
  
  stopTimers();
  
  if (state.plexPollInterval) {
    clearInterval(state.plexPollInterval);
    state.plexPollInterval = null;
  }
  if (state.authPopup && !state.authPopup.closed) {
    state.authPopup.close();
  }

  document.getElementById('btnPlexLogin').disabled = false;
  document.getElementById('authProgress').style.display = 'none';
  document.getElementById('authManualLink').style.display = 'none';
  document.getElementById('serverSelectorSection').style.display = 'none';
  document.getElementById('plexAuthSection').style.display = 'flex';
  document.getElementById('setupFeedback').style.display = 'none';
  document.getElementById('setupFeedback').textContent = '';

  switchTab('overview');
  showSetupModal();
}
