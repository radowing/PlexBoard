// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { showUpdatePrompt } from '../../src/js/ui/updatePrompt.js';

beforeEach(() => {
  document.body.innerHTML = `
    <div id="updatePrompt" class="update-prompt hidden">
      <button id="btnUpdateLater"></button>
      <button id="btnUpdateReload"></button>
    </div>`;
});

const bar = () => document.getElementById('updatePrompt');

describe('showUpdatePrompt', () => {
  it('shows the bar and reloads when asked', () => {
    const onReload = vi.fn();
    showUpdatePrompt(onReload);
    expect(bar().classList.contains('hidden')).toBe(false);

    document.getElementById('btnUpdateReload').click();
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(document.getElementById('btnUpdateReload').disabled).toBe(true);
  });

  it('hides the bar on "Later" without reloading', () => {
    const onReload = vi.fn();
    showUpdatePrompt(onReload);
    document.getElementById('btnUpdateLater').click();
    expect(bar().classList.contains('hidden')).toBe(true);
    expect(onReload).not.toHaveBeenCalled();
  });

  it('does nothing when the markup is missing', () => {
    document.body.innerHTML = '';
    expect(() => showUpdatePrompt(() => {})).not.toThrow();
  });
});
