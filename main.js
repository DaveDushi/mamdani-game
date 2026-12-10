import { Capacitor } from '@capacitor/core';
import { setupPosters } from './game/Posters.js';
import { frontPage } from './game/CityWire.js';
import { RIVALS } from './game/FamilyRace.js';
import { Shop, nextGoal } from './game/Shop.js';
import { startAnalytics, track, setupSupportLinks } from './game/Analytics.js';
import { Sound } from './game/Sound.js';
import { loadCast, loadMayor, loadOutfit } from './game/Cast.js';
import { ApiClient } from './game/ApiClient.js';
import { offerDomainMove } from './game/DomainMove.js';
import { DistanceRaceRoom, invitePattern, raceCode } from './game/DistanceRaceRoom.js';
import { raceSeatColors } from './game/DistanceRaceColors.js';
import { parseRaceNickname } from './backend/src/distance-race-nickname.js';
import {
    NIGHT_SHIFT_STAMPS, availableMode, emptyWallet, onWalletChange, purchasePowerup, purchaseSpeedUpgrade,
    readWallet, recordFamilyWin, startAttempt, walletBalance, walletLifetime
} from './game/Progression.js';

const $ = (id) => document.getElementById(id);
startAnalytics();
setupSupportLinks();
const screenIds = [
    'start-screen',
    'hud',
    'distance-race-screen',
    'pause-screen',
    'game-over-screen',
    'story-modal',
    'settings-modal',
    'instructions-modal',
    'shop-screen',
    'poster-room',
    'rankings-screen',
    'privacy-modal',
    'registration-modal',
    'feedback-modal'
];
const sound = new Sound(),
    api = new ApiClient();
const native = api.native;
const onlineKey = native ? 'mamdani_ios_online' : 'mamdani_online';
const scoreKey = native ? 'mamdani_ios_score_key' : 'mamdani_score_key';
const savedNameKey = 'mamdani_name_posted';
// The app asks first. The website plays online until the player turns it off.
const onlinePlay = () => native ? localStorage.getItem(onlineKey) === 'on' : localStorage.getItem(onlineKey) !== 'off';
const RESULT_GUARD_MS = 500;
const RECORD_FRESH_MS = 60000;
let run,
    fittingRoom,
    roomRequest,
    streetRequest,
    startButton,
    entryVersion = 0,
    view,
    resultVersion = 0,
    activeAttempt,
    lastResult,
    resultShownAt = 0,
    liveRecord,
    recordReadAt,
    recordFailed = false,
    trail = [],
    wallet = emptyWallet,
    walletAvailable = true;
const bought = async purchase => {
    const result = await purchase;
    wallet = result.wallet;
    walletAvailable = true;
    return result;
};
const shop = new Shop({
    select: () => updatePreview(),
    buySpeed: expectedLevel => bought(purchaseSpeedUpgrade(expectedLevel)),
    buyPower: (type, expectedLevel) => bought(purchasePowerup(type, expectedLevel)),
    resize: () => fittingRoom?.resize()
});
const best = () => Number(localStorage.getItem('mamdani_best_score')) || 0;
const bestFor = (mode) => mode === 'night' ? wallet.nightBest : best();
const modeKey = 'mamdani_run_type';
const modeNames = { day: 'Day Run', night: 'Night Shift' };
const selectedMode = () => availableMode(localStorage.getItem(modeKey), wallet);
const metres = (n) => Number(n).toLocaleString() + ' m';
const points = (n) => Number(n).toLocaleString();
const stampCount = (n) => n.toLocaleString() + (n === 1 ? ' stamp' : ' stamps');
const overlays = new Set(['story-modal', 'settings-modal', 'instructions-modal', 'privacy-modal', 'feedback-modal']);
const backdrops = new Set(['start-screen', 'game-over-screen']);
function show(id, focus, behind) {
    if (view !== id) {
        entryVersion++;
        clearStartButton();
    }
    view = id;
    if (overlays.has(id) && backdrops.has(trail[0]?.view)) behind = trail[0].view;
    for (const key of screenIds) {
        $(key).classList.toggle('hidden', key !== id && key !== behind);
        $(key).inert = key !== id;
    }
    (typeof focus === 'string' ? $(focus) : focus)?.focus({ preventScroll: true });
}
function remember() {
    trail.push({ view, focus: document.activeElement });
}
function open(id, focus = $(id).querySelector('.sheet-close')) {
    remember();
    show(id, focus);
    const body = $(id).querySelector('.sheet-body');
    if (body) body.scrollTop = 0;
}
function back() {
    const from = trail.pop();
    if (!from || from.view === 'start-screen') {
        home();
        (from?.focus?.id ? from.focus : $('start-btn')).focus({ preventScroll: true });
        return;
    }
    if (view === 'shop-screen') closeRoom();
    if (from.view === 'game-over-screen') paintGoal();
    if (from.view === 'settings-modal') paintSettings();
    show(from.view, from.focus);
}
function paintMenu() {
    const mode = selectedMode();
    const unlocked = wallet.nightUnlocked;
    const balance = walletBalance(wallet);
    $('mode-night').disabled = !unlocked;
    $('night-lock').toggleAttribute('hidden', unlocked);
    $('mode-day').setAttribute('aria-pressed', String(mode === 'day'));
    $('mode-night').setAttribute('aria-pressed', String(mode === 'night'));
    const lifetime = walletLifetime(wallet);
    $('menu-progress').hidden = unlocked || !walletAvailable;
    $('menu-meter').style.transform = 'scaleX(' + Math.min(1, lifetime / NIGHT_SHIFT_STAMPS) + ')';
    $('menu-wallet').textContent = !walletAvailable ? 'Stamp wallet unavailable on this device.'
        : unlocked ? stampCount(balance) + ' to spend in the shop'
        : !lifetime ? 'Grab stamps. Bank ' + NIGHT_SHIFT_STAMPS + ' and Night Shift opens.'
        : lifetime.toLocaleString() + ' of ' + NIGHT_SHIFT_STAMPS + ' stamps to Night Shift'
            + (wallet.spent ? ' · ' + balance.toLocaleString() + ' to spend' : '');
    $('start-btn').querySelector('span').textContent = 'Start ' + modeNames[mode];
    $('menu-best-label').textContent = mode === 'night' ? 'Night best' : 'Day best';
    $('menu-best').textContent = points(bestFor(mode));
    $('menu-record').textContent = !onlinePlay() || recordFailed ? '—' : liveRecord === undefined ? '…' : liveRecord === null ? 'None yet' : points(liveRecord);
    const wins = wallet.familyBest;
    $('takeover-count').textContent = wins + '/' + RIVALS.length;
    $('takeover-skyline').setAttribute('aria-label', wins + ' of ' + RIVALS.length + ' family wins in your best run');
    $('takeover-skyline').querySelectorAll('g').forEach((lot, index) => lot.classList.toggle('taken', index < wins));
}
// The menu never waits for this. A failed read shows a dash and tries again on the next visit.
async function refreshRecord() {
    if (view !== 'start-screen' || !onlinePlay() || performance.now() - recordReadAt < RECORD_FRESH_MS) return;
    recordReadAt = performance.now();
    const record = await api.getSeasonRecord();
    recordFailed = !record && liveRecord === undefined;
    if (record) liveRecord = record.score;
    else recordReadAt = undefined;
    if (view === 'start-screen') paintMenu();
}
async function refreshWallet() {
    try {
        wallet = await readWallet();
        walletAvailable = true;
    } catch {
        walletAvailable = false;
    }
    if (view === 'start-screen') paintMenu();
    if (view === 'shop-screen') shop.updateWallet(wallet, walletAvailable);
}
function selectMode(mode) {
    localStorage.setItem(modeKey, availableMode(mode, wallet));
    paintMenu();
}
$('mode-day').onclick = () => selectMode('day');
$('mode-night').onclick = () => selectMode('night');
function refreshVisibleWallet() {
    if (view === 'start-screen' || view === 'shop-screen') refreshWallet();
}
onWalletChange(refreshVisibleWallet);
window.addEventListener('focus', refreshVisibleWallet);
window.addEventListener('storage', (event) => {
    if (view === 'start-screen' && event.key === modeKey) refreshWallet();
});
function closeRoom() {
    if (run) run.stop();
    else fittingRoom?.close();
}
function home() {
    trail = [];
    closeRoom();
    activeAttempt = null;
    resultVersion++;
    $('load-status').hidden = true;
    show('start-screen');
    paintMenu();
    refreshWallet();
    setTimeout(refreshRecord, 250);
}
const soundButtons = document.querySelectorAll('.sound-toggle');
function updateSound() {
    for (const button of soundButtons) {
        button.setAttribute('aria-pressed', String(sound.enabled));
        button.querySelector('span').textContent = sound.enabled ? 'Sound on' : 'Sound off';
        button.querySelector('use').setAttribute('href', sound.enabled ? '#i-sound' : '#i-mute');
    }
}
for (const button of soundButtons) {
    button.addEventListener('click', () => {
        sound.toggle();
        updateSound();
    });
}
updateSound();
home();
offerDomainMove();
const preview = $('outfit-preview');
let drag = null;
// Keep a preview swipe from consuming the next tap on a shop button.
preview.addEventListener('touchstart', e => {
    if (e.cancelable) e.preventDefault();
}, { passive: false });
preview.addEventListener('pointerdown', e => {
    if (!fittingRoom?.active || !e.isPrimary || e.button !== 0 || drag) return;
    drag = { id: e.pointerId, x: e.clientX };
    preview.setPointerCapture(e.pointerId);
});
preview.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId || !fittingRoom?.active) return;
    const dx = e.clientX - drag.x;
    if (dx) fittingRoom.rotate(dx * 0.014);
    drag.x = e.clientX;
});
preview.addEventListener('lostpointercapture', e => {
    if (drag?.id === e.pointerId) drag = null;
});
preview.addEventListener('keydown', e => {
    if (!fittingRoom?.active || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    fittingRoom.rotate(e.key === 'ArrowLeft' ? -Math.PI / 4 : Math.PI / 4);
});
setupPosters(() => open('poster-room', 'poster-next'));
const previewStatus = $('preview-status');
let status = $('load-status');

function clearStartButton() {
    if (!startButton) return;
    startButton.disabled = false;
    startButton.removeAttribute('aria-busy');
    startButton = null;
    status.hidden = true;
}

function getRoom() {
    if (fittingRoom) return Promise.resolve(fittingRoom);
    roomRequest ??= Promise.all([
        import('./game/Wardrobe.js'),
        loadMayor(),
        afterPaint()
    ]).then(([{ createFittingRoom }, mayor]) => {
        if (view !== 'shop-screen' && view !== 'distance-race-screen' && !startButton) return null;
        return (fittingRoom = createFittingRoom($('game-canvas'), mayor));
    }).finally(() => { roomRequest = null; });
    return roomRequest;
}

function streetFiles() {
    return Promise.all([
        import('./game/Run.js'),
        loadCast(),
        import('./game/Geometry.js').then(module => module.preloadStreetArt()),
        document.fonts.load('700 16px Condensed')
    ]);
}

async function getStreet(ticket) {
    const outfit = shop.selected;
    const [files, room, clothing] = await Promise.all([run ? null : streetFiles(), getRoom(), outfitFiles(outfit)]);
    if (entryVersion !== ticket) return null;
    applyOutfit(room, outfit, clothing);
    if (run) return run;
    const [{ Run }, cast] = files;
    streetRequest ??= (async () => {
        const street = new Run($('game-canvas'), sound, null, cast, room);
        await street.ready;
        return (run = street);
    })().catch(error => { streetRequest = null; throw error; });
    return streetRequest;
}

function afterPaint() {
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function outfitFiles(outfit) {
    if (outfit.id === 'default' || fittingRoom?.player.rig.suits.has(outfit.id)) return null;
    return loadOutfit(outfit.id);
}

function applyOutfit(room, outfit, clothing) {
    const pieces = room.player.rig.addOutfit(outfit.id, clothing);
    if (pieces.length) run?.raceStage?.addOutfit(pieces);
    room.player.setSkin(outfit);
}

function openShop() {
    if (view === 'shop-screen') return;
    shop.open(wallet, walletAvailable);
    open('shop-screen', 'show-outfits');
    refreshWallet();
    updatePreview();
}

async function updatePreview() {
    const ticket = entryVersion;
    const outfit = shop.selected;
    if (fittingRoom?.active && fittingRoom.player.rig.suits.has(outfit.id)) {
        fittingRoom.player.setSkin(outfit);
        fittingRoom.render();
        previewStatus.hidden = true;
        $('shop-screen').classList.remove('preparing-preview');
        return;
    }
    previewStatus.hidden = false;
    previewStatus.textContent = 'Loading fitting room…';
    $('shop-screen').classList.add('preparing-preview');
    try {
        const [room, clothing] = await Promise.all([getRoom(), outfitFiles(outfit), afterPaint()]);
        if (streetRequest && !run) await streetRequest;
        if (entryVersion !== ticket || shop.selected !== outfit) return;
        applyOutfit(room, outfit, clothing);
        if (room.active) room.render();
        else if (run) run.showOutfit();
        else {
            room.player.reset();
            room.open();
        }
        previewStatus.hidden = true;
        $('shop-screen').classList.remove('preparing-preview');
    } catch (error) {
        console.error(error);
        if (entryVersion === ticket && shop.selected === outfit) previewStatus.textContent = 'Preview unavailable. You can still train or pick an outfit.';
    }
}

async function startRun(requested, button = $('start-btn')) {
    if (startButton) return;
    const ticket = ++entryVersion;
    startButton = button;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    status = $({ 'start-btn': 'load-status', 'pause-restart': 'pause-load-status' }[button.id] ?? 'result-load-status');
    status.hidden = false;
    status.textContent = 'Loading street…';
    try {
        const ready = getStreet(ticket);
        const online = onlinePlay();
        let openingRecord = online ? api.getSeasonRecord() : null;
        sound.unlock();
        const [street] = await Promise.all([ready, refreshWallet(), afterPaint()]);
        if (entryVersion !== ticket || !street) return;
        const attempt = {
            ...startAttempt(availableMode(requested ?? selectedMode(), wallet)),
            key: online ? playerKey() : null
        };
        attempt.previousBest = bestFor(attempt.mode);
        attempt.ticket = attempt.key ? api.startRun({
            key: attempt.key, mode: attempt.mode, wanted: () => activeAttempt === attempt
        }) : null;
        if (attempt.key) postSavedName(attempt.key);
        const recordProvider = online ? {
            getRecord() {
                const request = openingRecord ?? api.getSeasonRecord();
                openingRecord = null;
                return request;
            },
            async claim(score) {
                const issued = await attempt.ticket;
                if (!issued && !this.told) {
                    this.told = true;
                    street.bulletin('This run started offline. Donald only races ranked runs.', 'Race desk', true);
                }
                return issued && api.claimSeasonRecord({ key: attempt.key, ticket: issued.ticket, score, mode: attempt.mode });
            }
        } : undefined;
        attempt.ticket?.then(issued => { recordProvider.unranked = !issued; });
        activeAttempt = attempt;
        trail = [];
        street.onEnd = (score, gross, cause, stats) => finish(attempt, score, gross, cause, stats);
        street.onRaceWin = count => recordFamilyWin(count).catch(() => { walletAvailable = false; });
        street.onFinishPhoto = (canvas, stage) => { attempt.photo = finishPhoto(canvas, stage); };
        // Bank when the run ends, even if the player leaves during the celebration.
        street.onDefeat = (gross, score) => {
            settleScore(attempt, score);
            attempt.bank(gross, score).catch(() => { walletAvailable = false; });
        };
        resultVersion++;
        show('hud');
        street.start(attempt.mode, wallet.speedLevel, recordProvider, wallet.powerLevels);
        sound.play('start');
        afterPaint().then(() => import('./game/Geometry.js')).then(module => module.loadStreetDetails()).catch(() => {});
        track('game_start', { run_mode: attempt.mode });
    } catch (error) {
        console.error(error);
        if (entryVersion === ticket) {
            clearStartButton();
            status.hidden = false;
            status.textContent = 'The street could not load. Enable WebGL and try again.';
        }
    }
}

$('start-btn').onclick = () => startRun();

let distanceRoom;
let distanceStreet;
let distanceStarted = false;
let distanceWatching = null;
let distanceStartTimer;
let distanceEntry;
const distanceStatus = $('distance-race-status');
const readyDistance = $('distance-race-ready');
const startDistance = $('distance-race-start');
const watchDistance = $('distance-race-watch');
const watchSeat = $('distance-race-watch-seat');
const distanceMetrics = $('distance-race-metrics');
const inviteCode = $('distance-race-code');
const raceNickname = $('distance-race-nickname');
const raceNicknameKey = 'mamdani_race_nickname';
const inviteParam = new URL(location.href).searchParams.get('race');
$('distance-race-btn').hidden = native;

function distanceLine(sample) {
    if (sample?.disconnected) return 'Did not finish';
    return metres(Math.floor(sample?.distance ?? 0));
}

function raceEntrants(state) {
    return state.players.flatMap((sample, seat) => sample ? [{ seat, sample }] : []);
}

function rivalName(state, seat) {
    return state.players[seat]?.nickname ?? 'Player ' + (seat + 1);
}

function activeRivals(state) {
    return raceEntrants(state).filter(({ seat, sample }) => seat !== state.you && !sample.finished && !sample.disconnected);
}

function raceStandings(state, localSample) {
    const distance = sample => sample.disconnected ? -1 : Math.floor(sample.distance);
    return raceEntrants(state)
        .map(entry => entry.seat === state.you && localSample ? { ...entry, sample: localSample } : entry)
        .sort((a, b) => Number(b.seat === state.winner) - Number(a.seat === state.winner) ||
            distance(b.sample) - distance(a.sample))
        .map((entry, index, standings) => ({
            ...entry,
            place: index && entry.seat !== state.winner &&
                distance(entry.sample) === distance(standings[index - 1].sample)
                ? standings.findIndex(other => distance(other.sample) === distance(entry.sample)) + 1 : index + 1
        }));
}

function raceMetric(container, label, id) {
    const row = document.createElement('div');
    const title = document.createElement('dt');
    const value = document.createElement('dd');
    title.textContent = label;
    if (id) value.id = id;
    row.append(title, value);
    container.append(row);
    return { row, title, value };
}

function paintRaceDistances(room, state, sample) {
    const near = activeRivals(state)
        .sort((a, b) => Math.abs(a.sample.distance - sample.distance) - Math.abs(b.sample.distance - sample.distance))
        .slice(0, 3);
    room.nearbyRivals = near.map(({ seat, sample }) => [seat, sample]);
    const displayed = [...near].sort((a, b) => a.seat - b.seat);
    for (const entry of raceEntrants(state)) {
        if (displayed.length >= 3) break;
        if (entry.seat !== state.you && !displayed.some(other => other.seat === entry.seat)) displayed.push(entry);
    }
    const entries = [{ seat: state.you, sample }, ...displayed];
    const key = entries.map(entry => entry.seat).join(',');
    const group = raceEntrants(state).length > 2;
    if (distanceMetrics.dataset.seats !== key) {
        distanceMetrics.replaceChildren();
        distanceMetrics.dataset.seats = key;
        distanceMetrics.toggleAttribute('data-group', group);
        distanceMetrics.style.setProperty('--race-metrics', entries.length);
        for (const [index, { seat }] of entries.entries()) {
            const label = index ? state.players[seat].nickname ?? (group ? 'P' + (seat + 1) : rivalName(state, seat)) : 'You';
            const { row } = raceMetric(distanceMetrics, label,
                index === 0 ? 'distance-race-you' : index === 1 ? 'distance-race-rival' : '');
            row.className = 'pace';
            if (index) {
                row.dataset.seat = seat;
                row.style.setProperty('--racer-color', raceSeatColors[seat]);
                row.title = rivalName(state, seat);
            }
        }
    }
    if (group) {
        const place = raceStandings(state, sample).find(entry => entry.seat === state.you).place;
        distanceMetrics.firstElementChild.firstElementChild.textContent = 'You · ' + place + '/' + raceEntrants(state).length;
    }
    entries.forEach(({ sample }, index) => {
        distanceMetrics.children[index].lastElementChild.textContent = group && sample.disconnected ? 'DNF' : distanceLine(sample);
    });
}

function paintFinalStandings(state) {
    const results = $('distance-race-results');
    const standings = raceStandings(state);
    const firstRival = raceEntrants(state).find(entry => entry.seat !== state.you)?.seat;
    results.replaceChildren();
    for (const { seat, sample, place } of standings) {
        const name = seat === state.you ? 'You' : rivalName(state, seat);
        const rank = standings.length > 2 && !sample.disconnected ? place + '. ' : '';
        const { value } = raceMetric(results, rank + name, seat === state.you ? 'distance-race-your-result'
            : seat === firstRival ? 'distance-race-rival-result' : '');
        value.textContent = distanceLine(sample);
    }
}

function paintDistanceRoster(state) {
    const roster = $('distance-race-roster');
    roster.hidden = state.state !== 'waiting' && state.state !== 'countdown';
    if (roster.hidden) return;
    const entrants = raceEntrants(state).map(({ seat, sample }) => [
        rivalName(state, seat) + (seat === state.you ? ' (you)' : ''),
        sample.ready ? 'Ready' : 'Waiting'
    ]);
    const key = JSON.stringify(entrants);
    if (roster.dataset.entries === key) return;
    roster.replaceChildren(...entrants.map(([name, status]) => {
        const row = document.createElement('li');
        const label = document.createElement('strong');
        const ready = document.createElement('span');
        label.textContent = name;
        ready.textContent = status;
        row.append(label, ready);
        return row;
    }));
    roster.dataset.entries = key;
}

function paintDistanceWatch(room) {
    const state = room.state;
    const options = state.state === 'running' && (room.finalSample || state.self?.disconnected) ? activeRivals(state) : [];
    watchDistance.hidden = !options.length;
    $('distance-race-watch-picker').hidden = options.length < 2;
    const key = options.map(entry => entry.seat).join(',');
    if (watchSeat.dataset.seats !== key) {
        const selected = watchSeat.value;
        watchSeat.replaceChildren(...options.map(({ seat }) => new Option(rivalName(state, seat), seat)));
        if (options.some(({ seat }) => String(seat) === selected)) watchSeat.value = selected;
        watchSeat.dataset.seats = key;
    }
}

function setDistanceWatching(seat = null) {
    distanceWatching = seat;
    const watching = seat !== null;
    $('hud').classList.toggle('is-spectating', watching);
    $('distance-race-quit').textContent = watching ? 'Stop watching' : 'Quit race';
}

function stopWatchingDistanceRace() {
    setDistanceWatching();
    distanceStreet.stop();
    paintDistanceWatch(distanceRoom);
    show('distance-race-screen', watchDistance.hidden ? 'distance-race-leave' : 'distance-race-watch');
}

function announceDistanceWin(room) {
    if (room.winAnnounced) return;
    room.winAnnounced = true;
    const notice = $('distance-race-win');
    notice.textContent = 'You win!';
    setTimeout(() => {
        if (distanceRoom === room) notice.textContent = '';
    }, 3000);
}

function showNextDistanceCatch(room) {
    if (room.catchTimer || !room.catchNotices.length) return;
    const notice = $('distance-race-caught');
    notice.textContent = room.catchNotices.shift();
    room.catchTimer = setTimeout(() => {
        if (distanceRoom !== room) return;
        notice.textContent = '';
        room.catchTimer = null;
        if (distanceStreet?.mode === 'playing') showNextDistanceCatch(room);
    }, 3000);
}

function announceDistanceCatches(room, state) {
    for (const { seat, sample } of raceEntrants(state)) {
        if (seat === state.you || !sample.caught || room.caughtSeats.has(seat)) continue;
        room.caughtSeats.add(seat);
        room.catchNotices.push(rivalName(state, seat) + ' got caught');
    }
    showNextDistanceCatch(room);
}

function launchDistanceRace(room) {
    if (distanceRoom !== room || distanceStarted || !distanceStreet) return;
    distanceStarted = true;
    room.caughtSeats = new Set();
    room.catchNotices = [];
    distanceMetrics.dataset.seats = '';
    paintRaceDistances(room, room.state, { distance: 0 });
    $('distance-race-win').textContent = '';
    $('distance-race-caught').textContent = '';
    $('hud').classList.add('is-distance-race');
    show('hud');
    distanceStreet.start('day', 0, undefined, {}, {
        seed: room.state.seed,
        rivals: () => room.nearbyRivals,
        finish(sample) {
            room.finish(sample);
            if (room.state.state === 'finished') {
                paintDistanceRace(room, room.state, room.startAt);
                return;
            }
            paintDistanceWatch(room);
            distanceStatus.textContent = 'Run ended at ' + distanceLine(sample) + '. Waiting for the race to finish.';
            show('distance-race-screen', watchDistance.hidden ? 'distance-race-leave' : 'distance-race-watch');
        }
    });
    sound.play('start');
}

function paintDistanceRace(room, state, startAt) {
    if (distanceRoom !== room) return;
    clearTimeout(distanceStartTimer);
    $('distance-race-entry').hidden = true;
    $('distance-race-lobby').hidden = false;
    $('distance-race-room-code').textContent = state.code;
    const terminal = state.state === 'finished' || state.state === 'cancelled';
    const countdown = startAt !== null;
    const runningWinner = state.winner === state.you && distanceStreet?.mode === 'playing';
    if (runningWinner) announceDistanceWin(room);
    if (distanceStarted && distanceStreet?.mode === 'playing') announceDistanceCatches(room, state);
    paintDistanceRoster(state);
    $('distance-race-invite').hidden = terminal || countdown;
    $('distance-race-results').hidden = state.state !== 'finished';
    readyDistance.hidden = terminal || countdown || !!room.isReady;
    readyDistance.disabled = !!room.isReady || !!room.loading;
    startDistance.hidden = terminal || countdown || !state.open || state.you !== 0 || !room.isReady;
    startDistance.disabled = !state.canStart;
    paintDistanceWatch(room);
    if (terminal) {
        if (runningWinner) return;
        setDistanceWatching();
        distanceStreet?.stop();
        $('hud').classList.remove('is-distance-race');
        let focus = 'distance-race-leave';
        let message = 'This room closed. Create a new invite to race again.';
        if (state.state === 'finished') {
            paintFinalStandings(state);
            $('distance-race-title').textContent = state.winner === 'tie' ? 'Tie race'
                : state.winner === state.you ? 'You win!' : rivalName(state, state.winner) + ' wins!';
            focus = 'distance-race-title';
            message = '';
        }
        distanceStatus.textContent = message;
        show('distance-race-screen', focus);
        return;
    }
    if (distanceWatching !== null) {
        const watched = state.players[distanceWatching];
        if (!watched || watched.finished || watched.disconnected) stopWatchingDistanceRace();
        else $('distance-race-watch-metres').textContent = distanceLine(watched);
        return;
    }
    if (state.self?.disconnected) {
        if (view === 'hud') {
            distanceStreet?.stop();
            show('distance-race-screen', 'distance-race-leave');
        }
        distanceStatus.textContent = 'Your connection dropped. Waiting for your rival to finish.';
    } else if (countdown && !distanceStarted) {
        const count = () => {
            const remaining = startAt - performance.now();
            if (remaining <= 0) launchDistanceRace(room);
            else {
                const message = 'Starting in ' + Math.ceil(remaining / 1000) + '…';
                if (distanceStatus.textContent !== message) distanceStatus.textContent = message;
                distanceStartTimer = setTimeout(count, Math.min(100, remaining));
            }
        };
        count();
    } else if (distanceStarted) {
        const sample = room.finalSample ?? distanceStreet.distanceRaceSample();
        paintRaceDistances(room, state, sample);
        if (room.finalSample) {
            distanceStatus.textContent = 'Run ended at ' + distanceLine(room.finalSample) + '. Waiting for the race to finish.';
        }
    } else if (room.loadFailed) {
        distanceStatus.textContent = 'The course could not load. Enable WebGL and try again.';
    } else if (state.open) {
        const entrants = raceEntrants(state).map(entry => entry.sample);
        const ready = entrants.filter(sample => sample.ready).length;
        const status = ready + ' of ' + entrants.length + ' ready';
        distanceStatus.textContent = entrants.length < 2 ? 'Share the invite to add runners.'
            : room.isReady && ready === entrants.length && state.you !== 0 ? status + '. Waiting for the host to start.'
                : status + '.';
    } else if (state.opponent) {
        distanceStatus.textContent = room.isReady ? 'Waiting for your rival to get ready.'
            : state.opponent.ready ? 'Your rival is ready.' : 'Your rival joined. Get ready to start.';
    } else {
        distanceStatus.textContent = 'Send the invite to a friend.';
    }
}

async function enterDistanceRace(code = '') {
    if (distanceRoom) return;
    const nickname = raceNickname.value.trim() ? parseRaceNickname(raceNickname.value) : undefined;
    if (nickname === null) {
        distanceStatus.textContent = 'Enter a nickname up to 15 characters.';
        raceNickname.focus();
        return;
    }
    if (distanceEntry?.code !== code || distanceEntry.nickname !== nickname) {
        distanceEntry = { code, nickname, token: crypto.randomUUID() };
    }
    const room = new DistanceRaceRoom(api, {
        sample: () => distanceStarted && !room.state.self?.disconnected ? distanceStreet.distanceRaceSample() : null,
        update: (state, startAt) => paintDistanceRace(room, state, startAt),
        connection(connected, rejected, starting) {
            if (connected || distanceRoom !== room) return;
            if (starting && rejected) {
                distanceStatus.textContent = 'At least two runners must be ready to start.';
                return;
            }
            if (rejected) {
                clearTimeout(distanceStartTimer);
                setDistanceWatching();
                watchDistance.hidden = true;
                distanceStreet?.stop();
                $('hud').classList.remove('is-distance-race');
                show('distance-race-screen', 'distance-race-leave');
            }
            if (view === 'hud') {
                const distanceLabel = $(distanceWatching !== null ? 'distance-race-watch-metres' : 'distance-race-rival');
                if (distanceLabel) distanceLabel.textContent = 'Reconnecting…';
            }
            distanceStatus.textContent = rejected ? 'This race is no longer available.' : 'Reconnecting…';
        }
    }, distanceEntry.token);
    distanceRoom = room;
    const buttons = [$('distance-race-create'), $('distance-race-join-btn')];
    buttons.forEach(button => { button.disabled = true; });
    distanceStatus.textContent = code ? 'Joining race…' : 'Creating race…';
    const state = await room.enter(code, nickname);
    if (distanceRoom !== room) return;
    buttons.forEach(button => { button.disabled = false; });
    if (!state?.code) {
        if (state?.rejected) distanceEntry = null;
        distanceRoom = null;
        distanceStatus.textContent = state?.rejected
            ? 'This invite is unavailable. Check the code or ask for a new invite.'
            : 'Could not connect. Try again.';
    } else {
        localStorage.setItem(raceNicknameKey, nickname ?? '');
        distanceEntry = null;
        readyDistance.focus({ preventScroll: true });
    }
}

function openDistanceRace(code = '') {
    $('distance-race-title').textContent = 'Race with friends';
    $('distance-race-entry').hidden = false;
    $('distance-race-lobby').hidden = true;
    $('distance-race-create').disabled = $('distance-race-join-btn').disabled = false;
    $('distance-race-create').hidden = !!code;
    $('distance-race-copy').textContent = 'Copy invite link';
    readyDistance.textContent = 'Ready';
    startDistance.hidden = true;
    watchDistance.hidden = true;
    $('distance-race-watch-picker').hidden = true;
    inviteCode.value = code;
    raceNickname.value = localStorage.getItem(raceNicknameKey) ?? '';
    distanceStatus.textContent = '';
    show('distance-race-screen', 'distance-race-nickname', 'start-screen');
}

function leaveDistanceRace() {
    clearTimeout(distanceStartTimer);
    distanceRoom?.close();
    distanceRoom = distanceStreet = null;
    distanceEntry = null;
    distanceStarted = false;
    setDistanceWatching();
    $('hud').classList.remove('is-distance-race');
    const url = new URL(location.href);
    if (url.searchParams.has('race')) {
        url.searchParams.delete('race');
        history.replaceState(null, '', url);
    }
    home();
    $('distance-race-btn').focus({ preventScroll: true });
}

$('distance-race-btn').onclick = () => openDistanceRace();
$('distance-race-create').onclick = () => enterDistanceRace();
$('distance-race-join').onsubmit = event => {
    event.preventDefault();
    const code = raceCode(inviteCode.value);
    if (invitePattern.test(code)) enterDistanceRace(code);
    else distanceStatus.textContent = 'Enter the eight-character invite code.';
};
$('distance-race-copy').onclick = async () => {
    if (!distanceRoom?.state) return;
    const url = new URL(location.href);
    url.searchParams.set('race', distanceRoom.state.code);
    try {
        await navigator.clipboard.writeText(url.href);
        $('distance-race-copy').textContent = 'Link copied';
    } catch {
        distanceStatus.textContent = 'Share the invite code shown above.';
    }
};
readyDistance.onclick = async () => {
    const room = distanceRoom;
    if (!room || room.loading || room.isReady) return;
    const ticket = entryVersion;
    room.loading = true;
    room.loadFailed = false;
    readyDistance.disabled = true;
    readyDistance.textContent = 'Loading course…';
    sound.unlock();
    try {
        const street = await getStreet(ticket);
        if (distanceRoom !== room || !street) return;
        distanceStreet = street;
        room.ready(shop.selected.id);
        readyDistance.textContent = 'Ready';
        import('./game/Geometry.js').then(module => module.loadStreetDetails()).catch(() => {});
    } catch (error) {
        console.error(error);
        if (distanceRoom !== room) return;
        readyDistance.disabled = false;
        readyDistance.textContent = 'Ready';
        room.loadFailed = true;
        distanceStatus.textContent = 'The course could not load. Enable WebGL and try again.';
    } finally {
        room.loading = false;
    }
};
watchDistance.onclick = () => {
    const room = distanceRoom;
    if (!room || watchDistance.hidden || !distanceStreet) return;
    const seat = Number(watchSeat.value);
    const rival = () => room.state.players[seat];
    if (!distanceStreet.watchDistanceRace(room.state.seed, rival, seat)) return;
    setDistanceWatching(seat);
    $('distance-race-watching').textContent = 'Watching ' + rivalName(room.state, seat);
    $('distance-race-watch-metres').textContent = distanceLine(rival());
    show('hud', 'distance-race-quit');
};
startDistance.onclick = () => {
    if (!distanceRoom?.state.canStart) return;
    startDistance.disabled = true;
    distanceRoom.start();
};
$('distance-race-leave').onclick = leaveDistanceRace;
$('distance-race-quit').onclick = () => distanceWatching !== null ? stopWatchingDistanceRace() : leaveDistanceRace();
if (!native && inviteParam && invitePattern.test(raceCode(inviteParam))) openDistanceRace(raceCode(inviteParam));

// A tap or key meant for the run must not skip the front page.
const resultReady = () => performance.now() - resultShownAt > RESULT_GUARD_MS;
$('restart-btn').onclick = event => {
    if (resultReady()) startRun(lastResult.mode, event.currentTarget);
};
$('play-night').onclick = event => {
    selectMode('night');
    startRun('night', event.currentTarget);
};
$('shop-btn').onclick = openShop;
$('result-shop').onclick = openShop;

// Warm shared files after the title paints. Only a requested run constructs the city or starts its renderer.
afterPaint().then(() => {
    const connection = navigator.connection;
    if (document.hidden || connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || '')) return;
    const warmShared = () => {
        if (view !== 'start-screen' || startButton) return;
        loadMayor().catch(() => {});
        if (shop.selected.id !== 'default') outfitFiles(shop.selected)?.catch(() => {});
        import('./game/Wardrobe.js').catch(() => {});
        setTimeout(() => {
            if (view !== 'start-screen' || document.hidden || startButton) return;
            streetFiles().then(async () => {
                if (view === 'start-screen' && !startButton) await (await import('./game/Geometry.js')).loadStreetDetails();
            }).catch(() => {});
        }, 750);
    };
    if (window.requestIdleCallback) window.requestIdleCallback(warmShared, { timeout: 600 });
    else setTimeout(warmShared, 70);
});
$('story-btn').onclick = () => open('story-modal');
$('instructions-btn').onclick = $('pause-help').onclick = () => open('instructions-modal');
$('settings-btn').onclick = $('pause-settings').onclick = () => {
    paintSettings();
    open('settings-modal');
};
$('feedback-btn').hidden = native;
$('feedback-btn').onclick = () => {
    $('feedback-status').textContent = '';
    open('feedback-modal', 'feedback-msg');
};
$('wire-data-btn').hidden = !native;
$('privacy-feedback').hidden = native;
function paintSettings() {
    $('settings-online').textContent = onlinePlay() ? 'On' : 'Off';
}
for (const id of ['privacy-btn', 'wire-data-btn', 'result-online-settings']) {
    $(id).onclick = () => {
        $('online-play').checked = onlinePlay();
        $('delete-online-confirmation').hidden = true;
        $('delete-online-data').disabled = $('online-play').disabled || !localStorage.getItem(scoreKey);
        if (!$('online-play').disabled) $('privacy-status').textContent = '';
        open('privacy-modal', 'online-play');
    };
}
$('online-play').onchange = event => {
    localStorage.setItem(onlineKey, event.target.checked ? 'on' : 'off');
    $('privacy-status').textContent = event.target.checked ? 'Online play enabled for your next run.' : 'Online play is off.';
};
$('delete-online-data').onclick = () => {
    $('delete-online-confirmation').hidden = false;
    $('confirm-delete-online-data').focus();
};
$('cancel-delete-online-data').onclick = () => {
    $('delete-online-confirmation').hidden = true;
    $('delete-online-data').focus();
};
$('confirm-delete-online-data').onclick = async () => {
    const key = localStorage.getItem(scoreKey);
    if (!key || $('online-play').disabled) return;
    $('delete-online-confirmation').hidden = true;
    localStorage.setItem(onlineKey, 'off');
    $('online-play').checked = false;
    $('online-play').disabled = true;
    $('delete-online-data').disabled = true;
    $('privacy-status').textContent = 'Deleting online data…';
    const result = await api.deleteSeasonData(key);
    if (result.ok) {
        localStorage.removeItem(scoreKey);
        localStorage.removeItem('mamdani_name');
        localStorage.removeItem('mamdani_social');
        localStorage.removeItem(savedNameKey);
        updateNameButtons();
        $('privacy-status').textContent = 'Online data deleted. Online play is off.';
    } else {
        $('delete-online-data').disabled = false;
        $('privacy-status').textContent = 'Online play is off. Could not confirm deletion. Try again when connected.';
    }
    $('online-play').disabled = false;
    if (view === 'privacy-modal') $('online-play').focus();
};
document.querySelectorAll('[data-home]').forEach((b) =>
    b.addEventListener('click', () => {
        home();
        $('start-btn').focus({ preventScroll: true });
    })
);
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', back));
// A press on the dimmed backdrop closes a screen. A drag that only ends there does not.
let pressed;
document.addEventListener('pointerdown', event => { pressed = event.target; });
for (const id of ['story-modal', 'settings-modal', 'instructions-modal', 'privacy-modal', 'feedback-modal', 'rankings-screen', 'poster-room']) {
    $(id).addEventListener('click', event => {
        if (event.target === $(id) && pressed === $(id)) back();
    });
}
function paintPause() {
    const { mode } = activeAttempt;
    $('pause-mode').textContent = modeNames[mode];
    $('pause-points').textContent = Number($('score').textContent).toLocaleString();
    $('pause-best-label').textContent = mode === 'night' ? 'Night best' : 'Day best';
    $('pause-best').textContent = points(activeAttempt.previousBest);
    const part = name => $('race-checkpoint').querySelector('[data-approach-' + name + ']').textContent;
    $('pause-goal').textContent = run.race ? 'Racing ' + run.race.rival.name
        : [part('label'), part('name'), part('detail')].filter(Boolean).join(' · ');
}
function pause() {
    if (view !== 'hud' || distanceRoom) return;
    run.pause();
    paintPause();
    show('pause-screen', 'resume-btn');
}
function resume() {
    if (view === 'pause-screen') {
        show('hud');
        sound.unlock();
        run.resume();
    }
}
$('pause-btn').onclick = pause;
$('resume-btn').onclick = resume;
// Like Menu, a restart drops the run without banking it. Resume cancels one that is still loading.
$('pause-restart').onclick = event => startRun(activeAttempt.mode, event.currentTarget);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
});
window.addEventListener('blur', pause);
window.addEventListener('keydown', (e) => {
    if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code === 'Escape') {
        if (view === 'hud' && distanceWatching !== null) stopWatchingDistanceRace();
        else if (view === 'hud') pause();
        else if (view === 'distance-race-screen') leaveDistanceRace();
        else if (view === 'pause-screen') resume();
        else if (view === 'registration-modal') $('cancel-reg').click();
        else if (view === 'game-over-screen') {
            if (resultReady()) $('game-over-screen').querySelector('[data-home]').click();
        } else if (view !== 'start-screen') back();
    } else if (e.code === 'KeyP' && (view === 'hud' || view === 'pause-screen')) {
        if (view === 'hud') pause();
        else resume();
    } else if (view === 'start-screen' && e.code === 'Enter' && document.activeElement === document.body) {
        e.preventDefault();
        startRun();
    }
});

// The only credential for this player's scores and name. The older mamdani_player_id was public, so it is never sent.
function playerKey() {
    let key = localStorage.getItem(scoreKey);
    if (!key) {
        key = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
        localStorage.setItem(scoreKey, key);
    }
    return key;
}
const ownKey = () => onlinePlay() ? localStorage.getItem(scoreKey) : null;

// Carry a nickname saved under the public ID over to the private key.
async function postSavedName(key) {
    const name = localStorage.getItem('mamdani_name');
    if (native || !name || localStorage.getItem(savedNameKey) === name) return;
    const result = await api.register(key, name, localStorage.getItem('mamdani_social') || '', installed());
    if (result.ok && localStorage.getItem('mamdani_name') === name) localStorage.setItem(savedNameKey, name);
}
const installed = () =>
    Capacitor.isNativePlatform() ||
    matchMedia('(display-mode: standalone)').matches ||
    navigator.standalone === true;
if (!installed()) {
    if (/iPhone|iPad/i.test(navigator.userAgent))
        $('pwa-prompt').textContent = 'To install on iOS, open Share and choose Add to Home Screen.';
    else if (/Android/i.test(navigator.userAgent))
        $('pwa-prompt').textContent = 'Choose Install app in your browser menu to keep the game.';
}
// The last frame of a lost race shows whoever actually won it.
function finishPhoto(canvas, { rival, camera }) {
    const head = rival?.root.getObjectByName('mixamorigHead');
    if (!head) return null;
    const { width, height } = canvas;
    const place = head.getWorldPosition(rival.root.position.clone());
    const feet = rival.root.position.clone().project(camera).y;
    place.project(camera);
    const body = (place.y - feet) / 2 * height;
    const w = Math.min(width, body * 1.5), h = w / 2;
    const x = Math.max(0, Math.min(width - w, (place.x + 1) / 2 * width - w / 2));
    const y = Math.max(0, Math.min(height - h, (1 - place.y) / 2 * height - Math.min(h * .42, body * .2)));
    const photo = document.createElement('canvas');
    photo.width = 960;
    photo.height = 480;
    photo.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, 960, 480);
    return photo;
}

function showResultArt(overtime, rival, photo) {
    const figure = $('result-illustration');
    figure.dataset.rival = rival?.id ?? '';
    if (rival && rival.id !== 'donald') {
        const caption = document.createElement('figcaption');
        caption.textContent = rival.name;
        if (photo) {
            photo.setAttribute('role', 'img');
            photo.setAttribute('aria-label', rival.name + ' at the finish line.');
            figure.replaceChildren(photo, caption);
        } else figure.replaceChildren(caption);
        return;
    }
    const file = overtime ? 'takeover-finish.webp' : 'american-finish.webp';
    const src = import.meta.env.BASE_URL + 'art/' + file;
    const previous = figure.querySelector('img');
    if (previous?.getAttribute('src') === src) return;
    // A reused img can keep painting its previous portrait while the new source loads.
    const art = new Image(1050, 700);
    art.id = 'result-art';
    art.alt = overtime
        ? 'Zohran Mamdani before gray New York towers, between a Palestinian flag and a red banner bearing a gold hammer and sickle.'
        : 'Donald Trump waves at a New York race with a United States flag behind him.';
    art.decoding = 'async';
    art.src = src;
    figure.replaceChildren(art);
}

// The bar under the stamp receipt. The shop can move it while the front page waits.
function paintGoal() {
    const goal = walletAvailable ? nextGoal(wallet) : null;
    $('result-meter').parentElement.hidden = !goal;
    if (!walletAvailable) $('result-progress').textContent = 'Stamp wallet unavailable on this device.';
    else if (!goal) $('result-progress').textContent = 'Everything in the shop is yours.';
    else {
        const left = Math.round(10 * (goal.need - goal.have)) / 10;
        $('result-meter').style.transform = 'scaleX(' + Math.max(0, Math.min(1, goal.have / goal.need)) + ')';
        $('result-progress').textContent = left <= 0 ? goal.name + ' is in reach. Open the shop.'
            : goal.unlock ? stampCount(left) + ' to Night Shift'
            : stampCount(left) + ' to ' + goal.name + ' (' + stampCount(goal.need) + ')';
    }
    $('result-wallet').textContent = walletAvailable ? walletBalance(wallet).toLocaleString() : '—';
}

async function finish(attempt, score, gross, cause, stats) {
    if (activeAttempt !== attempt) return;
    activeAttempt = null;
    const version = ++resultVersion;
    const night = attempt.mode === 'night';
    const { cleanMoves, familyWins } = run;
    const { overtime } = run.world;
    const caught = !!run.capture;
    const seconds = Math.floor(run.elapsed);
    const result = settleScore(attempt, score);
    lastResult = result;
    let receipt;
    try {
        receipt = await attempt.bank(gross, score);
        if (receipt.unlocked) track('unlock_achievement', { achievement_id: 'night_shift' });
        wallet = receipt.wallet;
        walletAvailable = true;
    } catch {
        walletAvailable = false;
    }
    track('game_end', { run_mode: attempt.mode, score, distance_m: stats.metres, best_multiplier: stats.bestMultiplier, stamps_collected: gross, stamps_kept: receipt?.kept ?? 0, clean_moves: cleanMoves });
    if (version !== resultVersion) return;
    const issue = (Number(localStorage.getItem('mamdani_edition')) || 0) + 1;
    localStorage.setItem('mamdani_edition', String(issue));
    const rival = RIVALS.find(racer => cause === 'race:' + racer.id);
    const { slug, headline, copy } = frontPage(cause, issue - 1, { overtime, caught });
    const newBest = score > attempt.previousBest;
    $('result-edition').textContent = modeNames[attempt.mode] + (overtime ? ' · Overtime' : '') + ' · No. ' + issue;
    $('result-slug').textContent = rival ? slug + ' · ' + rival.name + ' wins' : slug;
    $('result-headline').textContent = headline;
    showResultArt(overtime, rival, attempt.photo);
    $('result-copy').textContent = copy;
    $('final-moves').textContent = cleanMoves;
    $('run-seconds').textContent = seconds + ' second' + (seconds === 1 ? '' : 's');
    $('final-distance').textContent = points(score);
    $('final-metres').textContent = metres(stats.metres);
    $('final-style').textContent = points(stats.stylePoints);
    $('final-multiplier').textContent = 'x' + stats.bestMultiplier;
    $('final-gross').textContent = gross.toLocaleString();
    $('final-tax').textContent = receipt ? receipt.tax.toLocaleString() : '—';
    $('result-banked').textContent = receipt ? '+' + stampCount(receipt.kept) + ' banked' : 'Stamps could not be saved';
    paintGoal();
    if (receipt?.unlocked) $('result-progress').textContent = 'Night Shift unlocked!';
    $('play-night').hidden = !receipt?.unlocked;
    $('result-family').textContent = familyWins + '/' + RIVALS.length;
    $('result-new-best').hidden = !newBest;
    $('result-best-label').textContent = newBest ? 'Previous best' : night ? 'Night Shift best' : 'Day Run best';
    $('pb-score').closest('dl').hidden = newBest && !attempt.previousBest;
    $('pb-score').textContent = points(newBest ? attempt.previousBest : bestFor(attempt.mode));
    $('pb-rank-display').textContent = '';
    $('result-unranked').hidden = true;
    $('result-online-settings').hidden = !native && onlinePlay();
    $('day-board').open = false;
    $('result-details').open = false;
    recordReadAt = undefined;
    resultShownAt = performance.now();
    show('game-over-screen', 'restart-btn');
    document.querySelector('.result-page').scrollTop = 0;
    if (newBest) setTimeout(() => { if (version === resultVersion) sound.play('newBest'); }, 650);
    loadBoard(version, result);
}

const shareButton = $('share-btn');
shareButton.hidden = !navigator.share && !navigator.clipboard?.writeText;
shareButton.onclick = async () => {
    if (!lastResult) return;
    const label = shareButton.querySelector('span');
    const text = 'I scored ' + points(lastResult.score) + ' in Mamdani Run. Trump has the receipts.';
    const url = 'https://mamdanirun.com';
    try {
        if (navigator.share) return await navigator.share({ title: 'Mamdani Run', text, url });
        await navigator.clipboard.writeText(text + ' ' + url);
        label.textContent = 'Copied';
    } catch (error) {
        if (error.name === 'AbortError') return;
        label.textContent = 'Could not share';
    }
    setTimeout(() => { label.textContent = 'Share'; }, 2200);
};

function settleScore(attempt, score) {
    if (attempt.result) return attempt.result;
    if (attempt.mode === 'day') localStorage.setItem('mamdani_best_score', Math.max(best(), score));
    const result = attempt.result = { key: attempt.key, ticket: attempt.ticket, mode: attempt.mode, score };
    if (result.key) postScore(result);
    return result;
}

function postScore(result, retry = false) {
    if (retry && result.submitFailed) {
        result.rank = null;
        result.submitFailed = false;
    }
    return result.rank ??= Promise.resolve(result.ticket).then(issued => issued
        ? api.submitSeasonScore({ key: result.key, ticket: issued.ticket, mode: result.mode, score: result.score })
        : { ok: false, unranked: true }
    ).then(rank => {
        result.submitFailed = !rank.ok;
        return rank;
    });
}

function showStandings(list, entries) {
    list.replaceChildren();
    if (!entries?.length) {
        list.textContent = entries ? 'No scores yet. The first ranked run takes the record.' : 'The standings could not be loaded.';
        return;
    }
    const table = document.createElement('table');
    table.setAttribute('aria-label', 'Global leaderboard');
    const header = table.createTHead().insertRow();
    for (const label of ['Rank', 'Runner', 'Score']) {
        const column = document.createElement('th');
        column.scope = 'col';
        column.textContent = label;
        header.append(column);
    }
    const rows = table.createTBody();
    entries.forEach((entry, index) => {
        const row = rows.insertRow();
        row.className = 'leaderboard-item';
        if (index < 3) row.dataset.medal = index + 1;
        const rank = document.createElement('b');
        rank.textContent = index + 1;
        row.insertCell().append(rank);
        const runner = row.insertCell();
        const name = document.createElement('bdi');
        name.textContent = entry.name || 'Anonymous';
        runner.append(name);
        if (entry.you) {
            row.classList.add('own');
            const you = document.createElement('small');
            you.className = 'rank-owner';
            you.textContent = 'You';
            runner.append(you);
        }
        if (!native && entry.social) {
            const link = document.createElement('a');
            const handle = String(entry.social).replace(/^@/, '');
            link.textContent = '@' + handle;
            link.href = 'https://truthsocial.com/@' + encodeURIComponent(handle);
            link.target = '_blank';
            link.rel = 'noopener';
            runner.append(link);
        }
        row.insertCell().textContent = points(entry.score);
    });
    list.append(table);
    scrollToOwn(list);
}

// The own row also sticks to the edge of the list, so it stays readable at any scroll position.
function scrollToOwn(list) {
    const own = list.querySelector('.own');
    list.scrollTop = own ? own.offsetTop - (list.clientHeight - own.offsetHeight) / 2 : 0;
}

// Counted from the player's best, which is what the board ranks.
function chaseLine(entries, { rank, bestScore }) {
    const listed = entries?.findIndex(entry => entry.you) ?? -1;
    const position = listed >= 0 ? listed + 1 : rank;
    if (!(position > 0)) return '';
    const place = 'Season rank #' + position;
    if (position === 1) return place + '. The record is yours.';
    if (listed > 0) return place + ' · ' + points(entries[listed - 1].score - entries[listed].score + 1) + ' points to #' + listed;
    if (entries?.length === 50) return place + ' · ' + points(entries[49].score - bestScore + 1) + ' points to the top 50';
    return place;
}

async function standings(list, retry, current) {
    list.textContent = 'Loading standings…';
    retry.hidden = true;
    const entries = await api.getSeasonLeaderboard(50, ownKey());
    if (current()) {
        showStandings(list, entries);
        retry.hidden = entries !== null;
    }
    return entries;
}

function paintRankPrompt(entries) {
    const own = entries?.find(entry => entry.you);
    const named = !!localStorage.getItem('mamdani_name');
    $('rankings-prompt').classList.toggle('callout', !named);
    $('rankings-prompt-copy').textContent = named ? (own || !entries ? '' : 'Your best is below the top 50.')
        : own ? 'You’re listed as ' + (own.name || 'Anonymous') + '.'
        : onlinePlay() ? 'Put a name to your next run.' : 'Online play is off, so your runs are not posted.';
}

let standingsRequest = 0;
async function openRankings(focus = 'close-rankings') {
    const request = ++standingsRequest;
    const current = () => view === 'rankings-screen' && request === standingsRequest;
    show('rankings-screen', focus);
    $('rankings-list').scrollTop = 0;
    paintRankPrompt(null);
    const entries = await standings($('rankings-list'), $('rankings-retry'), current);
    if (!current() || !entries) return;
    paintRankPrompt(entries);
    scrollToOwn($('rankings-list'));
}
$('rankings-btn').onclick = () => {
    remember();
    openRankings();
};
$('rankings-retry').onclick = () => openRankings();
$('close-rankings').onclick = back;
$('day-board').ontoggle = () => { if ($('day-board').open) scrollToOwn($('leaderboard-list')); };

async function loadBoard(version, result, retryScore = false) {
    if (!result) return;
    const current = () => version === resultVersion && result === lastResult;
    const list = $('leaderboard-list');
    const retry = $('result-board-retry');
    if (!result.key) {
        $('pb-rank-display').textContent = onlinePlay()
            ? 'Your next run can appear on the leaderboard.'
            : 'Online play is off. Score saved on this device.';
        await standings(list, retry, current);
        return;
    }
    list.textContent = 'Updating season standings…';
    retry.hidden = true;
    const rank = await postScore(result, retryScore);
    if (!current()) return;
    if (!rank.ok) {
        $('result-unranked').hidden = false;
        $('result-unranked').textContent = rank.unranked ? 'Not ranked. No connection at the start.'
            : rank.rejected ? 'Not ranked. The board turned this run down.'
            : 'Not posted yet. Open the leaderboard and tap Retry.';
        $('pb-rank-display').textContent = 'Score saved on this device.';
    } else $('result-unranked').hidden = true;
    const entries = await standings(list, retry, current);
    if (!current()) return;
    if (!rank.ok) {
        if (!rank.unranked && !rank.rejected) {
            $('day-board').open = true;
            retry.hidden = false;
        }
        return;
    }
    $('pb-rank-display').textContent = chaseLine(entries, rank);
}
$('result-board-retry').onclick = () => loadBoard(++resultVersion, lastResult, true);
let nameReturn;
function updateNameButtons() {
    const named = !!localStorage.getItem('mamdani_name');
    $('rankings-name-btn').textContent = named ? 'Edit name' : 'Add a name';
    $('join-lb-btn').textContent = named ? 'Edit leaderboard name' : 'Add your name to the leaderboard';
}
function openNameEditor(button) {
    nameReturn = { screen: view, button };
    const name = localStorage.getItem('mamdani_name') || '';
    const enableOnline = !onlinePlay();
    $('reg-name').value = name;
    $('reg-name').required = !native || !name;
    $('reg-social').value = native ? '' : localStorage.getItem('mamdani_social') || '';
    $('reg-social-label').hidden = native;
    $('reg-social-label').open = !native && !!$('reg-social').value;
    $('reg-help').textContent = 'Your nickname appears in the public rankings.'
        + (native && name ? ' Leave it blank to appear as “iPhone runner”.' : '')
        + (enableOnline ? ' Saving turns on online play for your next run.' : '');
    $('reg-error').textContent = '';
    $('submit-score-btn').textContent = enableOnline ? 'Save and enable online play' : 'Save name';
    show('registration-modal', 'reg-name', nameReturn.screen);
}
function closeNameEditor() {
    if (nameReturn.screen === 'rankings-screen') return openRankings(nameReturn.button);
    show('game-over-screen', nameReturn.button);
    return loadBoard(++resultVersion, lastResult);
}
updateNameButtons();
$('rankings-name-btn').onclick = () => openNameEditor('rankings-name-btn');
$('join-lb-btn').onclick = () => openNameEditor('join-lb-btn');
$('cancel-reg').onclick = $('close-reg').onclick = closeNameEditor;
$('register-form').onsubmit = async (e) => {
    e.preventDefault();
    const button = $('submit-score-btn');
    if (button.disabled) return;
    const name = $('reg-name').value.trim(),
        social = $('reg-social').value.trim();
    if ((!name && $('reg-name').required) || /[\p{Cc}\p{Cf}]/u.test(name)) {
        $('reg-error').textContent = 'Enter a display nickname up to 15 characters.';
        return;
    }
    button.disabled = true;
    $('cancel-reg').disabled = $('close-reg').disabled = true;
    $('reg-error').textContent = 'Saving…';
    const result = await api.register(playerKey(), name, social, installed());
    button.disabled = false;
    $('cancel-reg').disabled = $('close-reg').disabled = false;
    if (result.ok) {
        localStorage.setItem(savedNameKey, name);
        if (name) localStorage.setItem('mamdani_name', name);
        else localStorage.removeItem('mamdani_name');
        localStorage.setItem(onlineKey, 'on');
        if (native) localStorage.removeItem('mamdani_social');
        else if (social) localStorage.setItem('mamdani_social', social);
        else localStorage.removeItem('mamdani_social');
        updateNameButtons();
        closeNameEditor();
    } else $('reg-error').textContent = 'Couldn’t save your name. Try again.';
};
$('feedback-form').onsubmit = async (e) => {
    e.preventDefault();
    const message = $('feedback-msg').value.trim();
    if (!message) return;
    $('send-feedback-btn').disabled = true;
    const response = await api.sendFeedback(playerKey(), message);
    $('send-feedback-btn').disabled = false;
    $('feedback-status').textContent = response.ok
        ? 'Feedback sent. Thank you.'
        : 'Could not send. Try again.';
    if (response.ok) $('feedback-msg').value = '';
};
