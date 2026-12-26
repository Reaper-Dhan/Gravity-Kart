// What input and interface share: which device is in use, whether a menu has the controls, and menu navigation events.
const handlers = new Map();

export const bus = {
  menu: false, // true while a menu owns keys and buttons: nothing reaches the kart
  capture: null, // set while waiting for a new key binding: fn(code | null)
  kind: globalThis.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'keyboard',
  on(type, fn) {
    let set = handlers.get(type);
    if (!set) handlers.set(type, set = new Set());
    set.add(fn);
    return () => set.delete(fn);
  },
  emit(type, value) { for (const fn of handlers.get(type) ?? []) fn(value); },
  setKind(kind) { if (kind !== bus.kind) { bus.kind = kind; bus.emit('device', kind); } },
  setMenu(on) { if (on !== bus.menu) { bus.menu = on; bus.emit('menu', on); } },
};
