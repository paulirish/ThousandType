import { unhex as realUnhex, unhexArray as realUnhexArray } from '../../submodules/opentype.js/test/testutil.mjs';

export let lastUnhexStr = null;
export let lastUnhexArrayStr = null;
export const unhexCalls = [];

export function unhex(str) {
    lastUnhexStr = str;
    unhexCalls.push({ type: 'unhex', input: str });
    return realUnhex(str);
}

export function unhexArray(str) {
    lastUnhexArrayStr = str;
    unhexCalls.push({ type: 'unhexArray', input: str });
    return realUnhexArray(str);
}
