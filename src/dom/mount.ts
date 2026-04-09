import { enhance } from './enhance.js';

// `mount` is a convenience alias for `enhance`. It reads more naturally
// at the top level of an application: mount(document.body, setup).
export const mount: typeof enhance = enhance;
