import { describe, it, expect, vi } from 'vitest';
import { on, emit } from '../../src/js/events.js';

describe('events', () => {
  it('calls every listener with the detail', () => {
    const a = vi.fn();
    const b = vi.fn();
    on('t1', a);
    on('t1', b);
    emit('t1', 'stats');
    expect(a).toHaveBeenCalledWith('stats');
    expect(b).toHaveBeenCalledWith('stats');
  });

  it('stops calling a listener once removed', () => {
    const fn = vi.fn();
    const off = on('t2', fn);
    off();
    emit('t2');
    expect(fn).not.toHaveBeenCalled();
  });

  it('keeps calling the others when one throws', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const after = vi.fn();
    on('t3', () => {
      throw new Error('boom');
    });
    on('t3', after);
    emit('t3');
    expect(after).toHaveBeenCalled();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('ignores events nobody listens to', () => {
    expect(() => emit('nobody')).not.toThrow();
  });
});
