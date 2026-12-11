// SPDX-License-Identifier: MIT
// Fixture: each JS/TS network API once, then lines marked "trap" that only mention them.
import axios from 'axios';
import ky from 'ky';
const got = require('got/dist/source');
const lazy = await import('axios');
await fetch('/api/recipes');
const xhr = new XMLHttpRequest();
const ws = new WebSocket('wss://example.invalid/live');
const es = new EventSource('/events');
navigator.sendBeacon('/beacon', '');
const label = `count: ${await fetch('/api/count')}`; // code inside a template still counts
const g = globalThis.fetch;
// trap: fetch('/commented-out')
/* trap: new WebSocket('wss://example.invalid') and XMLHttpRequest */
const s1 = "trap: call fetch( later"; const s2 = 'trap: XMLHttpRequest, EventSource, sendBeacon';
const s3 = `trap: a template that says fetch( and WebSocket`;
const name = 'axios'; // trap: a string, not an import
store.fetch(1); // trap: a method called fetch on another object is not the global fetch
const prefetch = (x) => x; prefetch(2); // trap: a word that ends in fetch
