const fs = require('fs');

let content = fs.readFileSync('src/js/main.js', 'utf-8');

const func = 
function setFeedbackMessage(element, message, type = 'error') {
  if (!element) return;
  const iconSvg = type === 'success'
    ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>'
    : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>';
  element.className = \eedback-message \\;
  element.innerHTML = \\ <span>\</span>\;
  element.style.display = 'flex';
}
;

if (!content.includes('function setFeedbackMessage')) {
    content = content.replace('function saveDurationCache() {', func + '\nfunction saveDurationCache() {');
}

// Replacements
content = content.replace(
    "feedback.textContent = 'Failed to initiate Plex authentication. Try again or connect manually.';\r\n    feedback.className = 'feedback-message error';\r\n    feedback.style.display = 'block';",
    "setFeedbackMessage(feedback, 'Failed to initiate Plex authentication. Try again or connect manually.', 'error');"
);
content = content.replace(
    "feedback.textContent = 'Failed to initiate Plex authentication. Try again or connect manually.';\n    feedback.className = 'feedback-message error';\n    feedback.style.display = 'block';",
    "setFeedbackMessage(feedback, 'Failed to initiate Plex authentication. Try again or connect manually.', 'error');"
);

content = content.replace(
    "feedback.textContent = 'No Plex Media Servers found on your account. Verify your server is online.';\r\n      feedback.className = 'feedback-message error';\r\n      feedback.style.display = 'block';",
    "setFeedbackMessage(feedback, 'No Plex Media Servers found on your account. Verify your server is online.', 'error');"
);
content = content.replace(
    "feedback.textContent = 'No Plex Media Servers found on your account. Verify your server is online.';\n      feedback.className = 'feedback-message error';\n      feedback.style.display = 'block';",
    "setFeedbackMessage(feedback, 'No Plex Media Servers found on your account. Verify your server is online.', 'error');"
);

content = content.replace(
    "feedback.textContent = 'Failed to load servers. Check connection and try again.';\r\n    feedback.className = 'feedback-message error';\r\n    feedback.style.display = 'block';",
    "setFeedbackMessage(feedback, 'Failed to load servers. Check connection and try again.', 'error');"
);
content = content.replace(
    "feedback.textContent = 'Failed to load servers. Check connection and try again.';\n    feedback.className = 'feedback-message error';\n    feedback.style.display = 'block';",
    "setFeedbackMessage(feedback, 'Failed to load servers. Check connection and try again.', 'error');"
);

content = content.replace(
    "feedback.textContent = \No network connections found for server \"\\".\;\r\n    feedback.className = 'feedback-message error';\r\n    feedback.style.display = 'block';",
    "setFeedbackMessage(feedback, \No network connections found for server \"\\".\, 'error');"
);
content = content.replace(
    "feedback.textContent = \No network connections found for server \"\\".\;\n    feedback.className = 'feedback-message error';\n    feedback.style.display = 'block';",
    "setFeedbackMessage(feedback, \No network connections found for server \"\\".\, 'error');"
);

content = content.replace(
    "feedback.textContent = \Could not reach \"\\". Check network or configure Allowed Origins in Plex Settings.\;\r\n    feedback.className = 'feedback-message error';\r\n    feedback.style.display = 'block';",
    "setFeedbackMessage(feedback, \Could not reach \"\\". Check network or configure Allowed Origins in Plex Settings.\, 'error');"
);
content = content.replace(
    "feedback.textContent = \Could not reach \"\\". Check network or configure Allowed Origins in Plex Settings.\;\n    feedback.className = 'feedback-message error';\n    feedback.style.display = 'block';",
    "setFeedbackMessage(feedback, \Could not reach \"\\". Check network or configure Allowed Origins in Plex Settings.\, 'error');"
);


content = content.replace(
    "feedback.style.display = 'block';\r\n  feedback.className = 'feedback-message success';\r\n  feedback.textContent = 'Auto-connecting to server...';",
    "setFeedbackMessage(feedback, 'Auto-connecting to server...', 'success');"
);
content = content.replace(
    "feedback.style.display = 'block';\n  feedback.className = 'feedback-message success';\n  feedback.textContent = 'Auto-connecting to server...';",
    "setFeedbackMessage(feedback, 'Auto-connecting to server...', 'success');"
);

content = content.replace(
    "feedback.style.display = 'block';\r\n      feedback.className = 'feedback-message success';\r\n      feedback.textContent = 'Reconnecting to Plex Server...';",
    "setFeedbackMessage(feedback, 'Reconnecting to Plex Server...', 'success');"
);
content = content.replace(
    "feedback.style.display = 'block';\n      feedback.className = 'feedback-message success';\n      feedback.textContent = 'Reconnecting to Plex Server...';",
    "setFeedbackMessage(feedback, 'Reconnecting to Plex Server...', 'success');"
);

content = content.replace(
    "feedback.className = 'feedback-message error';\r\n    feedback.textContent = 'Auto-connect failed. Verify credentials below.';",
    "setFeedbackMessage(feedback, 'Auto-connect failed. Verify credentials below.', 'error');"
);
content = content.replace(
    "feedback.className = 'feedback-message error';\n    feedback.textContent = 'Auto-connect failed. Verify credentials below.';",
    "setFeedbackMessage(feedback, 'Auto-connect failed. Verify credentials below.', 'error');"
);

const table_err = \	body.innerHTML = \\\
      <tr>
        <td colspan="6" class="text-center text-error p-30">
          Failed to load watch history. Check connection.
        </td>
      </tr>
    \\\;\;
    
const table_err_r = \	body.innerHTML = \\\\\r
      <tr>\\r
        <td colspan="6" class="text-center text-error p-30">\\r
          Failed to load watch history. Check connection.\\r
        </td>\\r
      </tr>\\r
    \\\;\;

const table_err_new = \	body.innerHTML = \\\
      <tr>
        <td colspan="6" class="text-center text-muted p-30">
          <div style="display:flex; flex-direction:column; align-items:center; gap:8px;">
            <svg width="24" height="24" class="text-error" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
            <span class="text-error">Failed to load watch history. Check connection.</span>
          </div>
        </td>
      </tr>
    \\\;\;

content = content.replace(table_err, table_err_new);
content = content.replace(table_err_r, table_err_new);

fs.writeFileSync('src/js/main.js', content, 'utf-8');
console.log('Done');
