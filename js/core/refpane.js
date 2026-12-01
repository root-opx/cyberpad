/*
 * The reference pane (a second note, read-only, beside the editor): its decisions as pure functions.
 * Nothing here reads a note's text. Ids are opaque strings; anything else is treated as "no note".
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).refpane = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VIEWS = Object.freeze(['edit', 'split', 'preview']);
  const isId = (v) => typeof v === 'string' && v !== '';

  /**
   * What the workspace shows. `view` is the saved layout (it is never changed by the pane), `refOpen` whether a
   * reference note is chosen, `narrow` the phone layout, `zen` Zen mode.
   *   view       the layout on screen: the editor beside the pane while the pane shows, else the saved layout
   *   ref        'side' (right of the editor), 'over' (full width over the editor, narrow screens) or 'none'
   *   preview    whether the preview is rendered at all (it is not while the pane takes its place)
   *   viewLocked whether Write / Split / Read are off (the pane is open, shown or not)
   */
  function layout(opts) {
    const o = opts !== null && typeof opts === 'object' ? opts : {};
    const view = VIEWS.includes(o.view) ? o.view : 'split';
    const open = o.refOpen === true;
    const shown = open && o.zen !== true;
    return {
      view: shown ? 'split' : view,
      ref: shown ? (o.narrow === true ? 'over' : 'side') : 'none',
      preview: !shown && view !== 'edit',
      viewLocked: open,
    };
  }

  /** The reference note after `deletedId` was deleted: the same note, or null (the pane closes). */
  function afterDelete(refId, deletedId) {
    if (!isId(refId)) return null;
    return refId === deletedId ? null : refId;
  }

  /** Swap: the reference note becomes the edited one and the edited one the reference. Null when there is nothing to swap. */
  function afterSwap(activeId, refId) {
    if (!isId(activeId) || !isId(refId) || activeId === refId) return null;
    return { activeId: refId, refId: activeId };
  }

  /** The notes that can be chosen for the pane: every note but the open one, in the order given. */
  function pickable(ids, activeId) {
    if (!Array.isArray(ids)) return [];
    return ids.filter((id) => isId(id) && id !== activeId);
  }

  return { VIEWS, layout, afterDelete, afterSwap, pickable };
});
