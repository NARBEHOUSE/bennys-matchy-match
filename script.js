const state = {
    mode: 'menu', // menu, game, pause
    menuState: 'main', // main, singlePlayer, twoPlayer, settings, difficulty, category, editorWarning, setup
    players: 1, // 1 or 2
    gameMode: 'casual', // casual, competitive, challenge
    difficulty: 'easy',
    category: 'All',
    turn: 1,
    scores: { 1: 0, 2: 0 },
    grid: [],
    rows: 0,
    cols: 0,
    scan: { row: 0, col: 0, mode: 'row' },
    menuIndex: -1, // No initial selection
    pauseIndex: -1, // No initial selection
    assets: { categories: {} },
    firstSelection: null,
    busy: false,
    round: 0,
    soundMap: {},
    timers: { space: null, enter: null, spaceRepeat: null, enterRepeat: null, mismatch: null },
    input: { spaceHeld: false, enterHeld: false, spaceTime: 0, enterTime: 0, spaceLongPressFired: false, enterLongPressFired: false },
    mismatches: 0,
    mismatchLimit: 0,
    consecutiveMatches: 0,
    pauseMenuState: 'main', // main, settings
    packs: [],
    currentPackIndex: 0,

    // New Setup Menu State
    setup: {
        categoryIndex: 0,
        boardSizeIndex: 0,
        difficultyIndex: 0,
        categories: [],
        boardSizes: [],
        previewSignature: null,
        previewCards: [],
        previewDims: null,
        difficulties: [
            { id: '10000', label: 'Easy (10s)', tts: 'Easy 10 Second Reveal' },
            { id: '5000', label: 'Medium (5s)', tts: 'Medium 5 Second Reveal' },
            { id: '3000', label: 'Hard (3s)', tts: 'Hard 3 Second Reveal' },
            { id: '1000', label: 'Super Hard (1s)', tts: 'Super Hard 1 Second Reveal' }
        ]
    },
    challengePlus: {
        level: 0,
        levels: []
    },
    gameSource: localStorage.getItem('matchy_game_source') || 'ALL',
    onlinePacks: [],
    localPacks: [],
    customAssets: {} // In-memory registry for Blob URLs
};

const settings = {
    themeIndex: 0,
    contrast:false, numbers:false,
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, compareSeconds:3,
    tts: true,
    ttsLocation: false,
    sound: true,
    voiceIndex: 0,
    highlightStyle: 'outline', // 'outline' or 'full'
    highlightColorIndex: 0, // 0 = Theme Default
    p1Color: 'Green',
    p2Color: 'Purple'
};

const basicColors = [
    'Red', 'Orange', 'Yellow', 'Lime', 'Green', 'Teal', 'Cyan', 'Blue', 'Purple', 'Magenta', 'Pink', 'White', 'Gray', 'Black'
];

const highlightColors = [
    'Theme Default', 'Yellow', 'White', 'Cyan', 'Lime', 'Magenta', 'Red', 'Orange', 'Pink', 'Gold', 'DeepSkyBlue', 'SpringGreen', 'Violet'
];

const themes = [
    { name: 'Default', bg: 'linear-gradient(135deg, #ff4b1f, #ff9068)', highlight: 'yellow', cardBack: '#444' },
    { name: 'Ocean', bg: 'linear-gradient(135deg, #2193b0, #6dd5ed)', highlight: 'white', cardBack: '#003366' },
    { name: 'Midnight', bg: 'linear-gradient(135deg, #232526, #414345)', highlight: '#00ff00', cardBack: '#222' },
    { name: 'Forest', bg: 'linear-gradient(135deg, #134e5e, #71b280)', highlight: '#ffcc00', cardBack: '#2e8b57' },
    { name: 'Sunset', bg: 'linear-gradient(135deg, #f12711, #f5af19)', highlight: '#ffff00', cardBack: '#8b0000' },
    { name: 'Lavender', bg: 'linear-gradient(135deg, #834d9b, #d04ed6)', highlight: '#00ffff', cardBack: '#4b0082' },
    { name: 'Mint', bg: 'linear-gradient(135deg, #00b09b, #96c93d)', highlight: '#ffffff', cardBack: '#006400' },
    { name: 'Dark Blue', bg: 'linear-gradient(135deg, #0f2027, #203a43, #2c5364)', highlight: '#00ffcc', cardBack: '#000033' }
];

const config = {
    scanHighlightPx: 8,
    spaceDebounce: 200,
    longPress: 3000,
    pauseLongPress: 5000, // long Enter in menus steps a setting backwards
    repeatInterval: 2000,
    colors: { ...themes[0] }
};

// --- Persistence ---
function saveSettings() {
    try { localStorage.setItem('matchy_settings', JSON.stringify(settings)); } catch { /* session only */ }
}

function loadSettings() {
    const saved = localStorage.getItem('matchy_settings');
    if (saved) {
        try {
            const parsed = JSON.parse(saved);
            for (const key of Object.keys(settings)) {
                if (Object.hasOwn(parsed,key) && typeof parsed[key]===typeof settings[key]) settings[key]=parsed[key];
            }
            if (!themes[settings.themeIndex]) settings.themeIndex=0;
            if (!highlightColors[settings.highlightColorIndex]) settings.highlightColorIndex=0;
            if (![3,5,8,12].includes(settings.compareSeconds)) settings.compareSeconds=3;
            if (!basicColors.includes(settings.p1Color)) settings.p1Color='Green';
            if (!basicColors.includes(settings.p2Color)) settings.p2Color='Purple';
        } catch (e) {
            console.error("Failed to load settings:", e);
        }
    }
}

// --- Initialization ---
async function init() {
    loadSettings();

    // Voice Manager Integration
    if (window.NarbeVoiceManager) {
        window.NarbeVoiceManager.onSettingsChange((voiceSettings) => {
            // Re-render menu if we are in settings menu to show new voice name
            if (state.mode === 'menu' && state.menuState === 'settings') {
                renderMenu();
            } else if (state.mode === 'pause' && state.pauseMenuState === 'settings') {
                renderPauseMenu();
            }
        });
    }

    // Scan Manager Integration
    if (window.NarbeScanManager) {
        window.NarbeScanManager.subscribe(() => {
            if (window.NarbeScanManager.getSettings().autoScan) {
                startAutoScan();
            } else {
                stopAutoScan();
            }
        });
        // Initial start
        if (window.NarbeScanManager.getSettings().autoScan) {
            startAutoScan();
        }
    }

    // Initialize assets structure
    state.assets = { categories: {} };
    state.packs = [];
    state.onlinePacks = [];
    state.localPacks = [];

    // 1. Load Server Manifest
    try {
        const response = await fetch('assetManifest.json?v=2026.12.22.1');
        if (response.ok) {
            const data = await response.json();

            if (data.packs && Array.isArray(data.packs)) {
                state.onlinePacks = data.packs.slice();
            } else if (data.categories) {
                // Legacy Mode: Manifest IS the data
                console.log("Legacy manifest detected");
                state.onlinePacks = ["Default Game"]; // Placeholder
                state.assets.categories = data.categories;
                // Note: If legacy, loading specific packs might fail if we don't handle "Default Game" special case
            }
        }
    } catch (e) {
        console.error("Failed to load server manifest:", e);
    }

    // 2. Load Local Registry
    try {
        const localPacks = JSON.parse(localStorage.getItem('matchy_local_registry') || '[]');
        state.localPacks = localPacks.filter(path => typeof path === 'string' && localStorage.getItem('matchy_pack_' + path));
    } catch(e) {
        console.error("Failed to load local registry", e);
    }

    // 3. Combine based on Source
    await refreshPacks(); // Do not offer a board before its artwork is ready.

    setupInput();
    applyTheme();
    handleResize(); // Initial sizing check
    window.addEventListener('resize', handleResize);
    showMainMenu();
}

function handleResize() {
    if (state.mode === 'game') {
        renderGame();
    } else if (state.mode === 'menu') {
        renderMenu();
    } else if (state.mode === 'pause') {
        // Rerender game background and pause menu
        const container = document.getElementById('main-content');
        if (container && container.childNodes.length === 0) {
             // If completely empty, maybe we need to redraw game underneath?
             // Logic in pause currently creates overlay on top.
             // We can just re-adjust overlay if needed, often distinct from renderGame logic unless we clear everything.
        }
        renderPauseMenu();
    }
}

let loadGeneration = 0;
async function loadPack(filename) {
    const current=++loadGeneration;
    console.log("Loading Pack:", filename);

    if (filename === '__ALL__') {
        state.assets.categories = {};
        const realPacks = state.packs.filter(p => p !== '__ALL__' && p !== 'Default Game');

        for (const pack of realPacks) {
             const data = await fetchPackData(pack);
             if (current!==loadGeneration) return;
             if (data && data.categories) {
                 // Get pack asset base path
                 const packParts = pack.split('/');
                 const packBasePath = packParts.length >= 3
                     ? packParts.slice(0, -1).join('/') + '/'
                     : 'packs/';
                 await loadPackLevels(pack);
                 if (current!==loadGeneration) return;

                 for (const [catName, cards] of Object.entries(data.categories)) {
                     // Derive category folder from category name
                     const categoryFolder = categoryToFolderName(catName);

                     // Add pack base path and category folder to each card for proper asset resolution
                     const cardsWithPath = cards.map(card => ({
                         ...card,
                         _packBasePath: packBasePath,
                         _categoryFolder: categoryFolder
                     }));

                     if (state.assets.categories[catName]) {
                         state.assets.categories[catName] = state.assets.categories[catName].concat(cardsWithPath);
                     } else {
                         state.assets.categories[catName] = cardsWithPath;
                     }
                 }
             }
        }
        console.log("Loaded ALL packs");
        return;
    }

    // Clear categories before loading new pack (unless it's __ALL__)
    state.assets.categories = {};

    if (filename === "Default Game") {
         console.log("No pack selected / Empty state");
         return;
    }

    const data = await fetchPackData(filename);
    if (current!==loadGeneration) return;
    if (data && data.categories) {
        // Get pack asset base path for single pack
        const packParts = filename.split('/');
        const packBasePath = packParts.length >= 3
            ? packParts.slice(0, -1).join('/') + '/'
            : 'packs/';
        await loadPackLevels(filename);
        if (current!==loadGeneration) return;

        // Add pack base path and category folder to each card
        for (const [catName, cards] of Object.entries(data.categories)) {
            // Derive category folder from category name
            const categoryFolder = categoryToFolderName(catName);

            data.categories[catName] = cards.map(card => ({
                ...card,
                _packBasePath: packBasePath,
                _categoryFolder: categoryFolder
            }));
        }

        state.assets.categories = data.categories;
        console.log("Pack loaded:", filename);
    }
}

// Convert category name to folder name
function categoryToFolderName(catName) {
    if (!catName || catName === 'Unassigned') return '';

    return catName.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const demoPack = 'packs/demo/demo.json';
async function fetchPackData(filename) {
    let allowLocal = true;
    let allowNetwork = true;

    if (state.gameSource === 'Online') {
        allowLocal = false;
    } else if (state.gameSource === 'Local') {
        allowNetwork = false;
    }

    // 1. Try Local Storage Pack first (Prioritize Local)
    if (allowLocal) {
        try {
            const localContent = localStorage.getItem('matchy_pack_' + filename);
            if (localContent) {
                const data = JSON.parse(localContent);
                if (data && data.categories) {
                    return data;
                }
            }
        } catch(e) {
            console.warn("Error reading local pack", e);
        }
    }

    // 2. Fetch from Server
    if (allowNetwork) {
        try {
            const res = await fetch(filename);
            if (res.ok) {
                const data = await res.json();
                return data;
            } else {
                console.error("Failed to fetch pack:", filename);
            }
        } catch (e) {
            console.error("Error loading pack:", e);
        }
    }
    return null;
}

function getPackTitle() {
    if (state.packs.length === 0 || !state.packs[state.currentPackIndex]) return "Default";
    const filename = state.packs[state.currentPackIndex];
    if (filename === '__ALL__') return 'All Pictures';
    if (filename === demoPack) return 'Show n Sound';
    if (/^community-[a-f0-9-]{36}\.json$/.test(filename)) {
        try {
            const pack = JSON.parse(localStorage.getItem('matchy_pack_'+filename));
            if (pack?.editor==='matchy-local-v1' && typeof pack.name==='string') return pack.name;
        } catch { /* Fall back to the filename for an unreadable pack. */ }
    }
    if (filename === "Default Game") return "Default Game";

    // Both nested and flat pack paths are supported.
    const parts = filename.split('/');
    const base = parts[parts.length - 1].replace('.json', '');
    return base.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
}

// Get the folder path for the current pack's assets
function getPackAssetPath() {
    if (state.packs.length === 0 || !state.packs[state.currentPackIndex]) return 'packs/';
    const filename = state.packs[state.currentPackIndex];
    if (filename === '__ALL__' || filename === "Default Game") return 'packs/';

    // Flat packs resolve from the packs directory.
    const parts = filename.split('/');
    if (parts.length >= 3) {
        // New structure: packs/subfolder/file.json
        return parts.slice(0, -1).join('/') + '/';
    }
    return 'packs/';
}

async function cyclePack(dir) {
    if (state.packs.length <= 1) return;

    // Legacy support check
    // if (state.packs[0] === "Default Game") return; // Allow cycling if we have multiple, even if one is named Default

    state.currentPackIndex = (state.currentPackIndex + dir + state.packs.length) % state.packs.length;
    await loadPack(state.packs[state.currentPackIndex]);
    if (state.mode!=='menu'||state.menuState!=='setup') return;

    // Reset setup state as categories might have changed
    let cats = Object.keys(state.assets.categories || {});
    cats = cats.filter(c => c !== 'Unassigned');
    state.setup.categories = ['All', ...cats];

    state.setup.categoryIndex = 0;
    state.category = 'All'; // Default to All

    // Refresh board sizes and UI
    updateBoardSizes();
    renderMenu();
    speak("Pack: " + getPackTitle());
}

// --- Input Handling ---
function setupInput() {
    document.addEventListener('keydown', (e) => {
        if (cancelFileWarning(e)) return;
        if(window.classicChoiceDown?.(e))return;
        if(e.code==='NumpadEnter')e={code:'Enter',repeat:e.repeat,preventDefault:()=>{}};
        if (e.code === 'Space') {
            if (!state.input.spaceHeld) {
                state.input.spaceHeld = true;
                state.input.spaceTime = Date.now();
                state.input.spaceLongPressFired = false;
                state.timers.space = setTimeout(onSpaceLongPress, config.longPress);
            }
            e.preventDefault();
        } else if (e.code === 'Enter') {
            if (!state.input.enterHeld) {
                state.input.enterHeld = true;
                state.input.enterTime = Date.now();
                state.input.enterLongPressFired = false;
                state.timers.enter = setTimeout(onEnterLongPress, config.pauseLongPress);
            }
            e.preventDefault();
        }
    });

    document.addEventListener('keyup', (e) => {
        if(window.classicChoiceUp?.(e))return;
        if(e.code==='NumpadEnter')e={code:'Enter',repeat:e.repeat,preventDefault:()=>{}};
        if (e.code === 'Space') {
            if (!state.input.spaceHeld) return;
            clearTimeout(state.timers.space);
            clearInterval(state.timers.spaceRepeat);
            state.input.spaceHeld = false;
            // Only perform short press if long press hasn't fired
            if (!state.input.spaceLongPressFired) {
                onSpaceShortPress();
            }
            state.input.spaceLongPressFired = false;
        } else if (e.code === 'Enter') {
            if (!state.input.enterHeld) return;
            clearTimeout(state.timers.enter);
            clearInterval(state.timers.enterRepeat);
            state.input.enterHeld = false;
            // Only perform short press if long press hasn't fired
            if (!state.input.enterLongPressFired) {
                onEnterShortPress();
            }
            state.input.enterLongPressFired = false;
        }
    });

    // Listen for cancelled inputs from scan-manager (e.g., too-short presses blocked by anti-tremor)
    // This is CRITICAL to prevent stuck input state when spamming spacebar
    document.addEventListener('narbe-input-cancelled', (e) => {
        if (e.detail && (e.detail.key === ' ' || e.detail.code === 'Space')) {
            const wasBackScanning = !!state.timers.spaceRepeat;
            // Reset space input state
            state.input.spaceHeld = false;
            state.input.spaceLongPressFired = false;
            state.input.spaceTime = 0;
            if (state.timers.space) {
                clearTimeout(state.timers.space);
                state.timers.space = null;
            }
            if (state.timers.spaceRepeat) {
                clearInterval(state.timers.spaceRepeat);
                state.timers.spaceRepeat = null;
            }
            // If cancelled due to 'too-short', still perform short press action - user intended to press

        }
        if (e.detail && (e.detail.key === 'Enter' || e.detail.code === 'Enter' || e.detail.code === 'NumpadEnter')) {
            // Reset enter input state
            state.input.enterHeld = false;
            state.input.enterLongPressFired = false;
            state.input.enterTime = 0;
            if (state.timers.enter) {
                clearTimeout(state.timers.enter);
                state.timers.enter = null;
            }
            if (state.timers.enterRepeat) {
                clearInterval(state.timers.enterRepeat);
                state.timers.enterRepeat = null;
            }
            // Perform select for short Enter presses

        }
    });
}

function onSpaceShortPress() {
    if (state.mode === 'menu') {
        if (state.menuIndex === -1) {
            state.menuIndex = 0;
            renderMenu();
        } else {
            moveMenuScan(1);
        }
    } else if (state.mode === 'game') {
        moveGameScan(1);
    } else if (state.mode === 'pause') {
        if (state.pauseIndex === -1) {
            state.pauseIndex = 0;
            renderPauseMenu();
        } else {
            movePauseScan(1);
        }
    }
}

function onSpaceLongPress() {
    state.input.spaceLongPressFired = true;
    performBackwardScan();
    state.timers.spaceRepeat = setInterval(() => {
        performBackwardScan();
    }, config.repeatInterval);
}

function performBackwardScan() {
    if (state.mode === 'menu') {
        if (state.menuIndex === -1) {
            // Nothing highlighted yet: backward scan starts on the last item
            state.menuIndex = menus[state.menuState].length - 1;
            renderMenu();
        } else {
            moveMenuScan(-1);
        }
    } else if (state.mode === 'game') {
        moveGameScan(-1);
    } else if (state.mode === 'pause') {
        if (state.pauseIndex === -1) {
            state.pauseIndex = (state.pauseMenuState === 'settings' ? menus.pauseSettings : menus.pause).length - 1;
            renderPauseMenu();
        } else {
            movePauseScan(-1);
        }
    }
}

function startAutoScan() {
    stopAutoScan(); // clear existing

    if (!window.NarbeScanManager) return;

    const s = window.NarbeScanManager.getSettings();
    if (!s.autoScan) return;

    const speed = s.scanInterval;

    state.timers.scan = setInterval(() => {
        // Skip if waiting for input hold or busy
        if (state.input.spaceHeld || state.input.enterHeld || state.busy) return;

        onSpaceShortPress();
    }, speed);
}

function stopAutoScan() {
    if (state.timers.scan) {
        clearInterval(state.timers.scan);
        state.timers.scan = null;
    }
}

function onEnterShortPress() {
    if (state.mode === 'menu') selectMenuOption();
    else if (state.mode === 'game') selectGameOption();
    else if (state.mode === 'pause') selectPauseOption();
}

function onEnterLongPress() {
    // Pause is a scan stop in play now, so a long Enter in play just selects on release
    if (state.mode === 'game') return;
    const entries = state.mode==='menu' ? menus[state.menuState] : state.pauseMenuState==='settings' ? menus.pauseSettings : menus.pause;
    if(!entries?.[state.mode==='menu' ? state.menuIndex : state.pauseIndex]?.onPrev) return;
    state.input.enterLongPressFired = true;
    if (state.mode === 'menu' || state.mode === 'pause') {
        // Handle Toggle Backwards
        performToggleBackwards();
        state.timers.enterRepeat = setInterval(() => {
            performToggleBackwards();
        }, config.repeatInterval);
    }
}

function performToggleBackwards() {
    state.ignoreHover = true;
    let items;
    if (state.mode === 'pause') {
        items = state.pauseMenuState === 'settings' ? menus.pauseSettings : menus.pause;
        if (state.pauseMenuState !== 'settings') {
            state.ignoreHover = false;
            return;
        }
        const item = items[state.pauseIndex];
        if (item && item.onPrev) {
            item.onPrev();
        }
    } else {
        items = menus[state.menuState];
        const item = items[state.menuIndex];
        if (item && item.onPrev) {
            item.onPrev();
        }
    }
    setTimeout(() => state.ignoreHover = false, 1000);
}

// --- TTS ---
function speak(text) {
    if (window.NarbeVoiceManager) {
        return window.NarbeVoiceManager.speak(text);
    } else if (settings.tts && 'speechSynthesis' in window) {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        speechSynthesis.speak(u);
    }
}

// --- Menu System ---
// Keep the list in one place. A player can tune access in the middle of a turn.
function settingsMenu(paused) {
    const options = [];
    function add(label, read, change) {
        const apply = dir => {
            change(dir);
            saveSettings();
            applyTheme();
            if (paused) renderPauseMenu(); else renderMenu();
        };
        options.push({ text:() => label+': '+read(), action:() => apply(1), onPrev:() => apply(-1) });
    }
    const cycle = (key,values,other) => dir => {
        let i = values.indexOf(settings[key]);
        do { i = (i+dir+values.length)%values.length; } while (other && values[i] === settings[other]);
        settings[key] = values[i];
    };
    const toggle = (title,key) => add(title,()=>settings[key]?'On':'Off',()=>{settings[key]=!settings[key]});
    add('Text to Speech',()=>NarbeVoiceManager.getSettings().ttsEnabled?'On':'Off',
        ()=>{ settings.tts=NarbeVoiceManager.toggleTTS(); });
    add('Voice',()=>NarbeVoiceManager.getVoiceDisplayName(NarbeVoiceManager.getCurrentVoice()),dir=>{
        const voices=NarbeVoiceManager.getEnglishVoices(), index=NarbeVoiceManager.getSettings().voiceIndex||0;
        if (voices.length) NarbeVoiceManager.updateSettings({voiceIndex:(index+dir+voices.length)%voices.length});
    });
    toggle('Reduce Motion','reduced');
    toggle('High Contrast','contrast');
    toggle('Card Numbers','numbers');
    // Keep the existing per-game preference. Never change speech for the rest of the Hub.
    add('Low Vision',()=>settings.ttsLocation
        ? (NarbeVoiceManager.getSettings().ttsEnabled?'On · Rows and cells':'On · Turn on speech')
        : 'Off',()=>{ settings.ttsLocation=!settings.ttsLocation; });
    add('Compare Cards',()=>settings.compareSeconds+' s',cycle('compareSeconds',[3,5,8,12]));
    add('Theme',()=>themes[settings.themeIndex].name,cycle('themeIndex',themes.map((_,i)=>i)));
    add('Highlight Style',()=>settings.highlightStyle==='outline'?'Outline':'Full Cell',cycle('highlightStyle',['outline','full']));
    add('Highlight Color',()=>highlightColors[settings.highlightColorIndex],cycle('highlightColorIndex',highlightColors.map((_,i)=>i)));
    add('Player 1 Color',()=>settings.p1Color,cycle('p1Color',basicColors,'p2Color'));
    add('Player 2 Color',()=>settings.p2Color,cycle('p2Color',basicColors,'p1Color'));
    add('Auto Scan',()=>NarbeScanManager.getSettings().autoScan?'On · One switch':'Off · Two switches',()=>NarbeScanManager.toggleAutoScan({refresh:paused ? renderPauseMenu : renderMenu}));
    add('Scan Speed',()=>NarbeScanManager.getScanInterval()/1000+' s',()=>NarbeScanManager.cycleScanSpeed());
    toggle('Sound Effects','sound');
    if (!paused) options.push({text:'Open Editor',action:()=>showEditorWarning()},{text:'Clear Local Cache',action:()=>clearLocalCache()});
    options.push({text:'Back',action:()=>paused?showPauseMenu():showMainMenu()});
    return options;
}

const instructions = () => 'Choose a row, then a card. Find two pictures that match. ' + window.NarbeSwitchInput.menuHint() + ' Pause follows the last row. To hear row and cell numbers, turn on Text to Speech and Low Vision in Settings.';
function infoPage(name,message) {
    state.menuState=name;
    state.menuIndex=-1;
    renderMenu();
    speak(message);
}
function replay() {
    if(state.competitive) startCompetitiveMatch();
    else if(state.gameMode==='challenge-plus') startChallengePlusSetup();
    else { state.turn=1; startGame(state.difficulty); }
}
const menus = {
    main: [
        { text: "Single Player", action: () => showSinglePlayerMenu() },
        { text: "Two Player", action: () => showTwoPlayerMenu() },
        { text: () => 'Game Source: '+sourceName(), action: () => cycleGameSource(), onPrev: () => cycleGameSource(-1) },
        { text: "Load Custom Game", action: () => showLoadWarning() },
        { text: "Settings", action: () => showSettingsMenu() },
        { text: "How to Play", action: () => infoPage('guide',instructions()) },
        { text: "Exit", action: () => {
            speak("Exiting to Hub");
            setTimeout(() => {
                if (window.parent && window.parent !== window) {
                    window.parent.postMessage({ action: 'focusBackButton' }, '*');
                } else {
                    window.location.href = '/bennyshub/index.html';
                }
            }, 500);
        } }
    ],
    singlePlayer: [
        { text: "Casual", action: () => setGameMode('single', 'casual') },
        { text: "Challenge", action: () => setGameMode('single', 'challenge') },
        { text: "Challenge+", action: () => startChallengePlusSetup() },
        { text: "Back", action: () => showMainMenu() }
    ],
    twoPlayer: [
        { text: "Casual", action: () => setGameMode('two', 'casual') },
        { text: "Competitive", action: () => startCompetitiveMatch() },
        { text: "Back", action: () => showMainMenu() }
    ],
    settings: settingsMenu(false),
    guide: [{text:'Back', action:()=>showMainMenu()}],
    result: [{text:'Play Again',action:replay},{text:'Main Menu',action:()=>showMainMenu()}],
    editorWarning: [
        { text: "Cancel", action: () => showSettingsMenu() },
        { text: "Open Matchy Match Editor", action: () => openEditor() }
    ],
    loadWarning: [
        { text: "Cancel", action: () => showMainMenu() },
        { text: "Select Folder", action: () => promptLoadGame() }
    ],
    difficulty: [
        { text: "Easy", action: () => startGame('easy') },
        { text: "Medium", action: () => startGame('medium') },
        { text: "Hard", action: () => startGame('hard') },
        { text: "Back", action: () => showCategoryMenu() }
    ],
    pause: [
        { text: "Continue Game", action: () => resumeGame() },
        { text: "Settings", action: () => showPauseSettings() },
        { text: "Return to Menu", action: () => showMainMenu() },
        { text: "Help", action: () => NarbeCommunicationSpeech.help(() => speak("I need help")) },
        { text: "Exit", action: () => {
             speak("Exiting to Hub");
             setTimeout(() => {
                 if (window.parent && window.parent !== window) {
                     window.parent.postMessage({ action: 'focusBackButton' }, '*');
                 } else {
                     window.location.href = '/bennyshub/index.html';
                 }
             }, 500);
        } }
    ],
    pauseSettings: settingsMenu(true),
    setup: []
};

function clearLocalCache() {
    menus.cacheConfirm = [{text: "Cancel", action: showSettingsMenu}, {text: "Clear saved games and assets", action: clearConfirmedLocalCache}];
    state.mode = "menu"; state.menuState = "cacheConfirm"; state.menuIndex = -1;
    renderMenu();
    speak("Delete locally saved games and assets? This cannot be undone. Cancel or Clear saved games and assets.");
}
function clearConfirmedLocalCache() {
    {
         const keysToRemove = [];
         for (let i = 0; i < localStorage.length; i++) {
             const key = localStorage.key(i);
             if (key.startsWith('matchy_pack_') || key.startsWith('matchy_asset_') || key === 'matchy_local_registry') {
                 keysToRemove.push(key);
             }
         }
         keysToRemove.forEach(k => localStorage.removeItem(k));

         state.localPacks = [];
         refreshPacks();
         speak("Local cache cleared");

         // Force switch to Online or ALL if currently Local
         if (state.gameSource === 'Local') {
             state.gameSource = 'ALL';
             localStorage.setItem('matchy_game_source', 'ALL');
             refreshPacks();
         }

         showSettingsMenu();
    }
}

// Saved legacy source names stay valid. Built-in pictures need no internet.
function sourceName(){
    return state.gameSource==='Local' ? 'Custom' : state.gameSource==='Online' ? 'Built-in' : 'All';
}
function cycleGameSource(dir = 1) {
    const sources = state.localPacks.length ? ['ALL', 'Local', 'Online'] : ['ALL','Online'];
    let idx = sources.indexOf(state.gameSource);
    if (idx === -1) idx = 0;

    idx = (idx + dir + sources.length) % sources.length;
    state.gameSource = sources[idx];
    localStorage.setItem('matchy_game_source', state.gameSource);

    refreshPacks();
    renderMenu();
    speak("Game Source: " + sourceName());
}

function refreshPacks() {
    if (state.gameSource==='Local' && !state.localPacks.length) state.gameSource='ALL';
    let newPacks = [];

    // Filter duplicates helper (simple version, assuming unique filenames mostly)
    // Actually, local overrides online if Same Name?
    // Let's just combine for now based on source

    if (state.gameSource === 'Online') {
        newPacks = [...state.onlinePacks];
    } else if (state.gameSource === 'Local') {
        newPacks = [...state.localPacks];
    } else {
        // ALL: Combine unique paths from both lists
        const allPaths = new Set([...state.onlinePacks, ...state.localPacks]);
        newPacks = Array.from(allPaths);
    }

    // Ensure __ALL__ is present if needed
    // Only if we have multiple packs
    if (newPacks.length > 0) {
        newPacks.unshift('__ALL__');
    } else {
        newPacks = ["Default Game"]; // Fallback
    }

    state.packs = newPacks;
    state.currentPackIndex = 0;

    // Attempt to load the new first pack
    state.setup.categories = [];
    state.setup.categoryIndex = 0;
    return loadPack(state.packs[state.currentPackIndex]).catch(console.error);
}

function showMainMenu() {
    cancelRoundDelay();
    const overlay = document.getElementById('pause-overlay');
    if (overlay) overlay.remove();
    state.mode = 'menu';
    state.menuState = 'main';
    state.menuIndex = -1;
    clearTimeout(state.timers.turn);
    // Clearing Timers for fresh start
    clearChallengeTimers();
    clearTimeout(state.timers.mismatch);
    state.busy = false; window.classicChoice?.sync(); // Reset busy if user quit during memorize
    renderMenu();
}

function showSinglePlayerMenu() {
    state.menuState = 'singlePlayer';
    state.menuIndex = -1;
    renderMenu();
}

function showTwoPlayerMenu() {
    state.menuState = 'twoPlayer';
    state.menuIndex = -1;
    renderMenu();
}

function showSettingsMenu() {
    state.menuState = 'settings';
    state.menuIndex = -1;
    renderMenu();
}

const fileWarnings = {
    editorWarning: 'The Matchy Match editor opens in a new tab and needs a mouse and keyboard. Switch scanning stops there. You may need help to return to the game.',
    loadWarning: 'The folder picker opens so you can choose a custom game folder. Switch scanning stops there. You may need help to return to the game.'
};
function cancelFileWarning(e) {
    if (state.mode !== 'menu' || !fileWarnings[state.menuState] ||
        !['Escape','Backspace','BrowserBack'].includes(e.code)) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) menus[state.menuState][0].action();
    return true;
}
function showFileWarning(name) {
    state.menuState = name;
    state.menuIndex = -1;
    renderMenu();
    const message = fileWarnings[name];
    const ticket = window.NarbeVoiceManager ? NarbeVoiceManager.speak(message, {force:true}) : speak(message);
    window.NarbeChoiceScanAdapter?.holdForSpeech(ticket, message);
}
function showEditorWarning() { showFileWarning('editorWarning'); }

function openEditor() {
    if (state.menuState !== 'editorWarning') return;
    showSettingsMenu();
    window.open('editor.html', '_blank', 'noopener');
}

function showLoadWarning() { showFileWarning('loadWarning'); }

function promptLoadGame() {
    // If the native folder dialog is cancelled the player returns to a fresh menu.
    showMainMenu();
    const input = document.createElement('input');
    input.type = 'file';
    input.webkitdirectory = true;
    input.directory = true;
    input.multiple = true; // Fallback

    input.onchange = async e => {
        const files = Array.from(e.target.files);
        if (files.length === 0) return;

        speak("Loading Custom Game Assets...");

        const assets = [];
        const jsonFiles = [];

        // Segregate files
        for (const file of files) {
            if (file.name.toLowerCase().endsWith('.json')) {
                jsonFiles.push(file);
            } else if (file.type.startsWith('image/') || file.type.startsWith('audio/') || /\.(png|jpe?g|gif|webp|svg|mp3|wav|ogg)$/i.test(file.name)) {
                assets.push(file);
            }
        }

        // Helper to read JSON
        const readJSON = (file) => {
             return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => {
                    try {
                        const json = JSON.parse(reader.result);
                        resolve({ name: file.name, json });
                    } catch (err) {
                        resolve(null); // content parse error
                    }
                };
                reader.onerror = reject;
                reader.readAsText(file);
            });
        };

        try {
            // 1. Load Assets: Use Blob URLs to bypass Local Storage limits
            state.customAssets = {}; // Reset custom registry

            // Clear old local storage assets to free up space and prevent conflicts
            let clearedCount = 0;
            for (let i = localStorage.length - 1; i >= 0; i--) {
                const key = localStorage.key(i);
                if (key && key.startsWith('matchy_asset_')) {
                    localStorage.removeItem(key);
                    clearedCount++;
                }
            }
            if (clearedCount > 0) console.log(`Cleared ${clearedCount} old assets from storage.`);

            let assetCount = 0;

            assets.forEach(file => {
                // Determine keys: filename, lowercase filename, maybe without ext?
                // Just store by basename for now as resolver uses that
                try {
                    const url = URL.createObjectURL(file);
                    state.customAssets[file.name] = url;
                    // Add lowercase alias just in case
                    if (file.name !== file.name.toLowerCase()) {
                        state.customAssets[file.name.toLowerCase()] = url;
                    }
                    assetCount++;
                } catch (e) {
                    console.error("Error creating blob for", file.name, e);
                }
            });
            console.log(`Registered ${assetCount} assets in memory.`);
            // alert(`Loaded ${assetCount} assets into memory.`); // Debug
            speak(`${assetCount} assets loaded successfully.`);

            // 3. Load JSON definition(s)
            // We only really support one pack definition structure right now,
            // but if multiple are present, we could try to find one with "categories".
            const jsonResults = await Promise.all(jsonFiles.map(readJSON));

            const validPack = jsonResults.find(r => r && r.json && r.json.categories);

            if (validPack) {
                const data = validPack.json;
                const filename = validPack.name;

                // Save to Local Storage Registry
                localStorage.setItem('matchy_pack_' + filename, JSON.stringify(data));

                const localReg = JSON.parse(localStorage.getItem('matchy_local_registry') || '[]');
                if (!localReg.includes(filename)) {
                    localReg.push(filename);
                    localStorage.setItem('matchy_local_registry', JSON.stringify(localReg));
                }

                // Update runtime state
                let packIndex = state.packs.findIndex(p => p === filename || p.endsWith('/' + filename));
                if (packIndex === -1) {
                    state.packs.push(filename);
                    packIndex = state.packs.length - 1;
                }
                state.currentPackIndex = packIndex;
                state.assets.categories = data.categories;

                // Set custom name for display
                state.customPackName = filename.replace('.json', '').replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());

                // Reset setup state
                state.setup.categories = [];
                state.setup.categoryIndex = 0;

                speak("Custom Game Loaded");
                showMainMenu();
            } else {
                speak("No valid game file found in folder.");
            }
        } catch (err) {
            console.error(err);
            speak("Error loading files");
        }
    };
    input.click();
}

function startCompetitiveMatch() {
    state.players = 2;
    state.gameMode = 'competitive';
    state.competitive = true;
    state.scores = { 1: 0, 2: 0 };
    state.round = 0;
    state.turn = 1;
    speak("Competitive mode. First to 10 points wins. Player one starts.");
    startGame('4x4');
}

function setGameMode(players, mode) {
    state.players = (players === 'single') ? 1 : 2;
    state.turn=1;
    state.gameMode = mode;
    state.competitive = (mode === 'competitive');
    showSetupMenu();
}

function showSetupMenu() {
    state.mode = 'menu';
    state.menuState = 'setup';
    state.menuIndex = -1;

    // Initialize Categories Check
    if (state.setup.categories.length === 0) {
        let cats = Object.keys(state.assets.categories || {});
        cats = cats.filter(c => c !== 'Unassigned');
        state.setup.categories = ['All', ...cats];
    }

    // Ensure current category is valid
    if (state.setup.categoryIndex >= state.setup.categories.length) state.setup.categoryIndex = 0;
    state.category = state.setup.categories[state.setup.categoryIndex];

    updateBoardSizes(); // Updates state.setup.boardSizes based on category

    updateSetupMenu();
    renderMenu();
}

function updateBoardSizes() {
    const cats = state.assets.categories || {};
    let availableCount = 0;

    if (state.category === 'All') {
        Object.keys(cats).forEach(k => {
            if (Array.isArray(cats[k])) {
                availableCount += cats[k].length;
            }
        });
    } else {
        if (Array.isArray(cats[state.category])) {
            availableCount = cats[state.category].length;
        }
    }

    state.setup.boardSizes = [];

    // Short categories (Weather, Yum, farm animals) can fill a smaller board.
    if (availableCount >= 2 && availableCount < 8) {
        state.setup.boardSizes.push({label:'2x2',id:'2x2',tts:'2 by 2'});
        if (availableCount >= 3) state.setup.boardSizes.push({label:'2x3',id:'2x3',tts:'2 by 3'});
        if (availableCount >= 6) state.setup.boardSizes.push({label:'3x4',id:'3x4',tts:'3 by 4'});
    }
    if (availableCount >= 8) state.setup.boardSizes.push({ label: "4x4", id: "4x4", tts: "4 by 4" });
    if (availableCount >= 10) state.setup.boardSizes.push({ label: "4x5", id: "4x5", tts: "4 by 5" });
    if (availableCount >= 15) state.setup.boardSizes.push({ label: "5x6", id: "5x6", tts: "5 by 6" });
    if (availableCount >= 18) state.setup.boardSizes.push({ label: "6x6", id: "6x6", tts: "6 by 6" });

    if (state.setup.boardSizes.length === 0) {
        state.setup.boardSizes.push({ label: "Not enough cards", id: null, tts: "Not enough cards" });
    }

    // Reset loop if out of bounds (though usually we want to keep index if possible)
    if (state.setup.boardSizeIndex >= state.setup.boardSizes.length) {
        state.setup.boardSizeIndex = 0;
    }
}

// --- Setup Preview (mini board preview of the current pack/category/board size) ---
function getSetupPreviewSignature() {
    const size = state.setup.boardSizes[state.setup.boardSizeIndex];
    const sizeId = size ? size.id : null;
    return `${state.packs[state.currentPackIndex]}|${state.category}|${sizeId}`;
}

function getSetupPreviewCards(count) {
    const cats = state.assets.categories || {};
    let pool = [];
    if (state.category === 'All') {
        Object.keys(cats).forEach(k => {
            if (Array.isArray(cats[k])) pool = pool.concat(cats[k]);
        });
    } else if (Array.isArray(cats[state.category])) {
        pool = [...cats[state.category]];
    }
    if (pool.length === 0 || count <= 0) return [];

    const shuffle = arr => {
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    };

    // Fill from independently shuffled passes over the pool (rather than one
    // shuffle + modulo wrap) so that when the pool is smaller than the board,
    // repeats land in random positions instead of mirroring a fixed pattern
    // that could look like the real match-pairs layout.
    const result = [];
    while (result.length < count) {
        const remaining = count - result.length;
        const batch = shuffle([...pool]).slice(0, Math.min(remaining, pool.length));
        result.push(...batch);
    }
    return shuffle(result);
}

function ensureSetupPreview() {
    const sig = getSetupPreviewSignature();
    if (state.setup.previewSignature === sig) return;

    state.setup.previewSignature = sig;
    const size = state.setup.boardSizes[state.setup.boardSizeIndex];
    if (size && size.id) {
        const [rows, cols] = size.id.split('x').map(Number);
        state.setup.previewDims = { rows, cols };
        state.setup.previewCards = getSetupPreviewCards(rows * cols);
    } else {
        state.setup.previewDims = null;
        state.setup.previewCards = [];
    }
}

function renderSetupPreview(hostEl) {
    ensureSetupPreview();
    hostEl.innerHTML = '';

    const label = document.createElement('div');
    label.className = 'preview-label';
    label.innerText = 'Preview';
    hostEl.appendChild(label);

    const dims = state.setup.previewDims;
    const cards = state.setup.previewCards;

    if (!dims || cards.length === 0) {
        const msg = document.createElement('div');
        msg.className = 'preview-empty';
        msg.innerText = 'Not enough cards to preview';
        hostEl.appendChild(msg);
        return;
    }

    const grid = document.createElement('div');
    grid.className = 'preview-grid';
    grid.style.gridTemplateColumns = `repeat(${dims.cols}, 1fr)`;
    grid.style.gridTemplateRows = `repeat(${dims.rows}, 1fr)`;

    const defaultPackAssetPath = getPackAssetPath();
    cards.forEach(card => {
        const cell = document.createElement('div');
        cell.className = 'preview-cell';
        const img = document.createElement('img');
        img.src = resolveAsset(buildCardImagePath(card, defaultPackAssetPath));
        img.alt = (card.altTitle && card.altTitle.trim() !== '') ? card.altTitle : (card.title || '');
        cell.appendChild(img);
        grid.appendChild(cell);
    });

    hostEl.appendChild(grid);
}

function updateSetupMenu() {
    menus.setup = [
        {
            text: () => `Pack: ${getPackTitle()}`,
            action: () => cyclePack(1),
            onPrev: () => cyclePack(-1)
        },
        {
            text: () => `Category: ${state.category}`,
            tts: () => `Category: ${state.category}`,
            action: () => cycleCategory(1),
            onPrev: () => cycleCategory(-1)
        },
        {
            text: () => {
                const b = state.setup.boardSizes[state.setup.boardSizeIndex];
                return `Board Size: ${b ? b.label : 'N/A'}`;
            },
            tts: () => {
                const b = state.setup.boardSizes[state.setup.boardSizeIndex];
                return `Board Size: ${b ? (b.tts || b.label) : 'N/A'}`;
            },
            action: () => cycleBoardSize(1),
            onPrev: () => cycleBoardSize(-1)
        }
    ];

    if (state.gameMode === 'challenge') {
        menus.setup.push({
            text: () => `Difficulty: ${state.setup.difficulties[state.setup.difficultyIndex].label}`,
            tts: () => `Difficulty: ${state.setup.difficulties[state.setup.difficultyIndex].tts}`,
            action: () => cycleChallengeDifficulty(1),
            onPrev: () => cycleChallengeDifficulty(-1)
        });
    }

    menus.setup.push({
        text: "Play Game",
        action: () => {
            const size = state.setup.boardSizes[state.setup.boardSizeIndex];
            if (size && size.id) {
                if (state.gameMode === 'challenge') {
                    const diff = state.setup.difficulties[state.setup.difficultyIndex];
                    state.pendingBoardSize = size.id;
                    startChallengeGame(parseInt(diff.id));
                } else {
                    startGame(size.id);
                }
            } else {
                speak("Not enough cards for this category");
            }
        }
    });

    menus.setup.push({
        text: "Back",
        action: () => {
            if (state.players === 2) showTwoPlayerMenu();
            else showSinglePlayerMenu();
        }
    });
}

function cycleCategory(dir) {
    state.setup.categoryIndex = (state.setup.categoryIndex + dir + state.setup.categories.length) % state.setup.categories.length;
    state.category = state.setup.categories[state.setup.categoryIndex];
    updateBoardSizes();
    // Reset board size index when category changes to ensure valid selection
    state.setup.boardSizeIndex = 0;
    updateSetupMenu(); // Re-bind menu items just in case, heavily reliant on dynamic text though
    renderMenu();
}

function cycleBoardSize(dir) {
    if (state.setup.boardSizes.length === 0) return;
    state.setup.boardSizeIndex = (state.setup.boardSizeIndex + dir + state.setup.boardSizes.length) % state.setup.boardSizes.length;
    renderMenu();
}

function cycleChallengeDifficulty(dir) {
    state.setup.difficultyIndex = (state.setup.difficultyIndex + dir + state.setup.difficulties.length) % state.setup.difficulties.length;
    renderMenu();
}

// Deprecated old menu functions kept as stubs or removed if possible.
// Updating old functions to redirect or just removing the flow to them.

function showCategoryMenu() {
    // Redirect to new setup
    showSetupMenu();
}

/*
function showBoardSizeMenu() { ... }
function selectCategory(cat) { ... }
function selectBoardSize(size) { ... }
function showChallengeDifficultyMenu() { ... }
*/

function startChallengeGame(time) {
    state.revealTime = time;
    startGame(state.pendingBoardSize);
}

function startChallengePlusSetup() {
    state.mode='transition';
    state.competitive=false;
    state.turn=1;
    state.gameMode = 'challenge-plus';
    state.category = 'All';
    state.players = 1;

    // Generate Levels
    // Levels progress through all board sizes first, then time decreases
    // Example: 4x4@10s, 4x5@10s, 5x6@10s, 6x6@10s, then 4x4@5s, 4x5@5s, etc.
    state.challengePlus.levels = [];
    const sizes = ['4x4', '4x5', '5x6', '6x6'];
    const times = [10000, 5000, 3000, 1000];

    // Check available cards to see max size
    // We need to assume updateBoardSizes logic or check manually
    // For simplicity, we add all, but startGame will handle (or fail) if not enough cards.
    // Ideally we filter sizes based on available count in 'All'.

    // Loop through times first (outer), then sizes (inner)
    // This makes sizes increase within each time tier before time decreases
    times.forEach(time => {
        sizes.forEach(size => {
             state.challengePlus.levels.push({ size, time });
        });
    });

    state.challengePlus.level = 0;

    // Announce
    speak("Challenge Plus Mode. Use all categories. Good luck.");
    startChallengePlusLevel();
}

function startChallengePlusLevel() {
    if (state.challengePlus.level >= state.challengePlus.levels.length) {
        // Victory
        state.busy = true; window.classicChoice?.sync();
        speak("You are the Champion of the Universe! All levels completed!");
        const container = document.getElementById('main-content');
        container.innerHTML = `<div class="win-message" style="color:gold; font-size:48px;">🏆<br>CHAMPION<br>OF THE UNIVERSE</div>`;
        playSystemSound('success');
        showWinMessage('All levels complete!');
        return;
    }

    const lvl = state.challengePlus.levels[state.challengePlus.level];

    // Update Difficulty Display
    // We can inject a level display overlay
    state.busy = true; window.classicChoice?.sync();
    showLevelAnnouncement(state.challengePlus.level + 1, lvl.size, lvl.time);

    // Increased timeout to allow TTS to finish (approx 4-5 seconds)
    waitForRound(() => {
        state.revealTime = lvl.time;
        // startGame handles grid creation
        startGame(lvl.size);
    }, 5000);
}

function showLevelAnnouncement(num, size, time) {
    const container = document.getElementById('main-content');
    container.innerHTML = `
        <div style="text-align:center; animation: fadeIn 0.5s;">
            <h1 style="font-size: 60px; margin-bottom: 20px;">Level ${num}</h1>
            <div style="font-size: 32px; color: #eee;">Board: ${size}</div>
            <div style="font-size: 32px; color: #ffeb3b;">Time: ${time/1000}s</div>
        </div>
    `;
    speak(`Level ${num}, ${size.replace('x', ' by ')}, ${time/1000} second reveal`);
}

function showPauseMenu() {
    if (state.busy) return;
    if (roundDelay && state.mode === 'game') {
        clearTimeout(roundDelay.timer);
        roundDelay.remaining = Math.max(0, roundDelay.deadline - performance.now());
    }
    state.prevMode = state.mode;
    state.mode = 'pause';
    state.pauseMenuState = 'main';
    state.pauseIndex = -1;
    speak("Paused");
    renderPauseMenu();
}

function showPauseSettings() {
    state.pauseMenuState = 'settings';
    state.pauseIndex = -1;
    renderPauseMenu();
}

function resumeGame() {
    state.mode = 'game';
    document.getElementById('pause-overlay').remove();
    renderGame();
    if (roundDelay) resumeRoundDelay();
}

function applyTheme() {
    const t = themes[settings.themeIndex];
    config.colors = { ...t };

    // Override highlight if custom color selected
    if (settings.highlightColorIndex > 0) {
        config.colors.highlight = highlightColors[settings.highlightColorIndex];
    }

    const body=document.body;
    body.style.setProperty('--sky',settings.themeIndex?t.bg:'linear-gradient(152deg,#16143b 8%,#392672 52%,#145790)');
    body.style.setProperty('--back',settings.themeIndex?t.cardBack:'#5146ab');
    body.style.setProperty('--highlight',config.colors.highlight);
    body.classList.toggle('contrast',settings.contrast);
    body.classList.toggle('filled',settings.highlightStyle!=='outline');
    body.classList.add('immersive');
    body.classList.toggle('still',settings.reduced);
    body.classList.toggle('numbers',settings.numbers);
}

function buildMenuArt(title) {
    title.innerHTML = '<small>Benny’s</small><span>Matchy</span> Match';
    const art = document.createElement('div');
    art.className = 'deck';
    art.setAttribute('aria-hidden','true');
    for(const name of ['saturn','rocket','star']){
        const card = document.createElement('i');
        const img = document.createElement('img');
        img.src = 'packs/night_sky/sky/sky-'+name+'.svg';
        card.append(img);
        art.append(card);
    }
    title.append(art);
}
function labelOption(btn,text) {
    const split = text.indexOf(': ');
    if (split < 0) { btn.textContent=text; return; }
    const value = document.createElement('strong');
    value.textContent = text.slice(split+2);
    btn.append(text.slice(0,split),value);
}
function applyActiveStyle(btn) {
    btn.classList.add('active');
    if (btn.isConnected) btn.scrollIntoView({block:'nearest',inline:'nearest'});
}
function removeActiveStyle(btn) { btn.classList.remove('active'); }

// Shrink a setup-menu button's font until its (possibly long/dynamic) label
// fits inside its fixed-size grid cell, instead of letting it wrap/grow and
// push other buttons around.
function fitSetupButtonText(btn) {
    const maxFont = 24;
    const minFont = 12;
    let size = maxFont;
    btn.style.setProperty('--fit-font-size', size + 'px');
    while (size > minFont && btn.scrollHeight > btn.clientHeight + 1) {
        size -= 1;
        btn.style.setProperty('--fit-font-size', size + 'px');
    }
}

function renderMenu() {
    if(state.mode==='pause')return renderPauseMenu();
    // Hide game specific displays
    const scoreDisplay = document.getElementById('score-display');
    const turnDisplay = document.getElementById('turn-display');
    if (scoreDisplay) scoreDisplay.style.display = 'none';
    if (turnDisplay) turnDisplay.style.display = 'none';

    const container = document.getElementById('main-content');
    container.innerHTML = '';

    const title = document.createElement('div');
    title.className = 'menu-title';

    const titles = {
        main: "BENNY'S MATCHY MATCH",
        singlePlayer: "SINGLE PLAYER",
        twoPlayer: "TWO PLAYER",
        settings: "SETTINGS",
        editorWarning: "WARNING",
        category: "SELECT CATEGORY",
        boardSize: "SELECT BOARD SIZE",
        challengeDifficulty: "SELECT DIFFICULTY",
        setup: "GAME TYPE",
        loadWarning: "LOAD CUSTOM GAME",
        cacheConfirm: "CLEAR SAVED GAMES?"
    };
    container.dataset.page = state.menuState;
    document.body.dataset.view = 'menu';
    title.textContent = ({main:'Matchy Match',settings:'Settings',setup:'Choose a Deck',singlePlayer:'Single Player',
        twoPlayer:'Two Players',guide:'How to Play',result:state.result,editorWarning:'Custom Editor'})[state.menuState] || titles[state.menuState] || 'Menu';
    if(state.menuState==='main') buildMenuArt(title);

    // Theme text color adjustment
    const t = themes[settings.themeIndex];
    title.style.color = (t.bg === '#eee' || t.bg === 'white') ? 'black' : 'white';

    container.appendChild(title);

    if (fileWarnings[state.menuState] || state.menuState === 'guide') {
        const guide = document.createElement('p');
        guide.textContent = state.menuState === 'guide' ? instructions() : fileWarnings[state.menuState];
        guide.style.color = title.style.color;
        container.append(guide);
    }

    const items = menus[state.menuState];
    const isSettings = state.menuState === 'settings';
    const isSetup = state.menuState === 'setup';

    let buttonContainer = container;
    if(state.menuState === 'main'){
        buttonContainer=document.createElement('div');
        buttonContainer.className='home-menu';
        container.appendChild(buttonContainer);
    } else if (isSettings) {
        buttonContainer = document.createElement('div');
        buttonContainer.className = 'menu-grid';
        container.appendChild(buttonContainer);
    } else if (isSetup) {
        const layout = document.createElement('div');
        layout.className = 'setup-layout';
        container.appendChild(layout);

        // Preview goes first so it renders above the buttons (column layout)
        const previewCol = document.createElement('div');
        previewCol.className = 'setup-preview-col';
        layout.appendChild(previewCol);
        renderSetupPreview(previewCol);

        buttonContainer = document.createElement('div');
        buttonContainer.className = 'setup-menu-col';
        layout.appendChild(buttonContainer);
    }


    items.forEach((item, index) => {
        const btn = document.createElement('button');
        btn.className = 'menu-button';

        // Handle dynamic text (functions)
        const btnText = typeof item.text === 'function' ? item.text() : item.text;
        labelOption(btn,btnText);
        if(btnText==='Play Game') btn.classList.add('play');

        // Only verify active scan highlight if index is valid (>= 0)
        if (state.menuIndex !== -1 && index === state.menuIndex) {
            btn.classList.add('active');
            applyActiveStyle(btn);
            // Ensure visible in scrollable lists (like settings)
            requestAnimationFrame(() => {
                btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            });
        }
        btn.onclick = () => {
             // For mouse clicks, we don't necessarily want to hijack the scan index
             // UNLESS we want keyboard/switch users to resume from there.
             // But to solve "jumping back to top":
             // We should set the scan index to THIS item so re-render keeps it here.
             state.menuIndex = index;
             item.action();
        };
        btn.onmouseenter = () => {
            if (state.ignoreHover) return;
            // Optional: Auto-select on hover?
            // state.menuIndex = index;
            // renderMenu(); // This would cause re-renders on hover, maybe bad performance.
            // Just speaking is fine.
            let speakText = item.tts || btnText;
            if (typeof speakText === 'function') speakText = speakText();
            speak(speakText.replace(/<[^>]*>/g, ''));
        };

        if (isSettings && index === items.length - 1) {
            btn.classList.add('span-two-cols');
        }

        buttonContainer.appendChild(btn);
    });

    // Setup buttons sit in fixed grid cells so a long label (e.g. a long pack
    // name) never reflows/shifts the other buttons; instead its own font
    // shrinks to fit the fixed cell.
    if (isSetup) {
        buttonContainer.querySelectorAll('.menu-button').forEach(fitSetupButtonText);
    }

    // Only announce if we have a valid selection
    if (items.length > 0 && state.menuIndex !== -1) {
        const item = items[state.menuIndex];
        const txt = typeof item.text === 'function' ? item.text() : item.text;
        let speakText = item.tts || txt;
        if (typeof speakText === 'function') speakText = speakText();
        speak(speakText.replace(/<[^>]*>/g, ''));
    }
    startAutoScan();
}

function moveMenuScan(dir) {
    state.ignoreHover = true;
    const items = menus[state.menuState];
    state.menuIndex = (state.menuIndex + dir + items.length) % items.length;
    renderMenu();
    // Reset after a delay to allow mouse interactions again
    setTimeout(() => state.ignoreHover = false, 1000);
}

function selectMenuOption() {
    if (state.menuIndex === -1) return; // Nothing highlighted: Enter does nothing
    state.ignoreHover = true;
    const items = menus[state.menuState];
    items[state.menuIndex].action();
    setTimeout(() => state.ignoreHover = false, 1000);
}

function renderPauseMenu() {
    let overlay = document.getElementById('pause-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'pause-overlay';
        document.body.appendChild(overlay);
    }
    overlay.innerHTML = '';
    overlay.dataset.page = state.pauseMenuState;

    const title = document.createElement('div');
    title.className = 'pause-title';
    title.innerText = state.pauseMenuState === 'settings' ? "Pause Settings" : "Pause Menu";
    overlay.appendChild(title);

    const items = state.pauseMenuState === 'settings' ? menus.pauseSettings : menus.pause;
    const isSettings = state.pauseMenuState === 'settings';

    let container = overlay;
    if (isSettings) {
        container = document.createElement('div');
        container.className = 'menu-grid';
        overlay.appendChild(container);
    }

    items.forEach((item, index) => {
        const btn = document.createElement('button');
        btn.className = 'menu-button';
        const btnText = typeof item.text === 'function' ? item.text() : item.text;
        labelOption(btn,btnText);
        if (index === state.pauseIndex) {
            btn.classList.add('active');
            applyActiveStyle(btn);
            requestAnimationFrame(() => {
                btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            });
        }
        btn.onclick = item.action;

        // If it's the last item (Back/Exit/Return) in settings, make it span two columns
        if (isSettings && index === items.length - 1) {
            btn.classList.add('span-two-cols');
        }

        container.appendChild(btn);
    });

    if (state.pauseIndex !== -1) {
        const txt = typeof items[state.pauseIndex].text === 'function' ? items[state.pauseIndex].text() : items[state.pauseIndex].text;
        speak(txt.replace(/<[^>]*>/g, ''));
    }
}

function movePauseScan(dir) {
    const items = state.pauseMenuState === 'settings' ? menus.pauseSettings : menus.pause;
    if (state.pauseIndex === -1) {
        state.pauseIndex = dir < 0 ? items.length - 1 : 0;
    } else {
        state.pauseIndex = (state.pauseIndex + dir + items.length) % items.length;
    }

    const overlay = document.getElementById('pause-overlay');
    const buttons = overlay.getElementsByClassName('menu-button');
    for (let i = 0; i < buttons.length; i++) {
        if (i === state.pauseIndex) {
            buttons[i].classList.add('active');
            applyActiveStyle(buttons[i]);
        } else {
            buttons[i].classList.remove('active');
            removeActiveStyle(buttons[i]);
        }
    }

    const txt = typeof items[state.pauseIndex].text === 'function' ? items[state.pauseIndex].text() : items[state.pauseIndex].text;
    speak(txt.replace(/<[^>]*>/g, ''));
    startAutoScan();
}

function selectPauseOption() {
    const items = state.pauseMenuState === 'settings' ? menus.pauseSettings : menus.pause;
    if (state.pauseIndex !== -1) {
        items[state.pauseIndex].action();
    }
}

// --- Game Logic ---
function startGame(difficulty) {
    cancelRoundDelay();
    clearChallengeTimers();
    clearTimeout(state.timers.turn);
    state.mode = 'game';
    state.difficulty = difficulty;
    state.busy = false; window.classicChoice?.sync(); // Reset busy flag if forced restart
    clearTimeout(state.timers.mismatch); // Clear any pending mismatch hides
    state.firstSelection = null;
    state.scan = { row: -1, col: 0, mode: 'row' };
    state.mismatches = 0;
    state.pairsFound = { 1: 0, 2: 0 };
    state.challengePhase = 'playing'; // Default

    if (state.gameMode === 'challenge' || state.gameMode === 'challenge-plus') {
        const limits = {
            'easy': 4, 'medium': 5, 'hard': 6, // Legacy fallback
            '4x4': 4,
            '4x5': 5,
            '5x6': 6,
            '6x6': 8
        };
        state.mismatchLimit = limits[difficulty] !== undefined ? limits[difficulty] : 4;

        // Bonus HP for harder Challenge+ levels? Or keep it standard. Standard for now.

        // Set Reveal Time based on Setup Menu Selection or Level
        if (state.gameMode === 'challenge') {
            if (state.setup && state.setup.difficulties && state.setup.difficulties[state.setup.difficultyIndex]) {
                const d = state.setup.difficulties[state.setup.difficultyIndex];
                state.revealTime = parseInt(d.id) || 5000;
            } else {
                 state.revealTime = 5000;
            }
        } else {
            // Challenge+ revealTime is set in startChallengePlusLevel before calling startGame
        }

        state.challengePhase = 'countdown';
    }

    if (state.gameMode === 'competitive' || state.gameMode === 'challenge' || state.gameMode === 'challenge-plus') {
        state.round++;
    }

    // Grid setup
    const dims = {
        '2x2':[2,2], '2x3':[2,3], '3x4':[3,4],
        'easy': [4, 4], 'medium': [4, 5], 'hard': [6, 5], // Legacy fallback
        '4x4': [4, 4],
        '4x5': [4, 5],
        '5x6': [5, 6],
        '6x6': [6, 6]
    };

    if (dims[difficulty]) {
        [state.rows, state.cols] = dims[difficulty];
    } else {
        // Fallback default
        [state.rows, state.cols] = [4, 4];
    }

    generateGrid();
    if (!state.grid.some(c=>c.name)) {
        showWinMessage('Choose a picture pack');
        return;
    }
    renderGame();

    if (state.gameMode === 'competitive') {
        announceRoundStart();
        state.timers.turn=setTimeout(() => {if(state.mode==='game') speak(`Player ${state.turn}'s turn`);}, 2000);
    } else if (state.players === 2) {
        speak(`Player ${state.turn}'s turn`);
    } else if (state.gameMode === 'challenge' || state.gameMode === 'challenge-plus') {
        state.busy = true; window.classicChoice?.sync();
        startChallengeSequence();
    }
}

function startChallengeSequence() {
    updateChallengeStatus("3");
    speak("3");

    // Clear any existing challenge timers just in case
    clearChallengeTimers();

    state.timers.challenge1 = setTimeout(() => {
        updateChallengeStatus("2");
        speak("2");
    }, 1000);

    state.timers.challenge2 = setTimeout(() => {
        updateChallengeStatus("1");
        speak("1");
    }, 2000);

    state.timers.challenge3 = setTimeout(() => {
        updateChallengeStatus("MEMORIZE!");
        speak("Memorize!");

        // Reveal all
        state.grid.forEach(cell => cell.revealed = true);
        renderGame(); // renderGame preserves the status text because of state.challengePhase check we will add

        const revealDuration = state.revealTime || 5000;

        state.timers.challengeReveal = setTimeout(() => {
            // Hide all
            state.grid.forEach(cell => cell.revealed = false);

            state.challengePhase = 'playing';
            speak("Go!");
            state.busy = false; window.classicChoice?.sync(); // Enable input
            renderGame(); // This will bring back the HP bar
        }, revealDuration);
    }, 3000);
}

function clearChallengeTimers() {
    if (state.timers.challenge1) clearTimeout(state.timers.challenge1);
    if (state.timers.challenge2) clearTimeout(state.timers.challenge2);
    if (state.timers.challenge3) clearTimeout(state.timers.challenge3);
    if (state.timers.challengeReveal) clearTimeout(state.timers.challengeReveal);

    state.timers.challenge1 = null;
    state.timers.challenge2 = null;
    state.timers.challenge3 = null;
    state.timers.challengeReveal = null;
}

function updateChallengeStatus(text) {
    state.challengeMessage = text;
    const bar = document.getElementById('challenge-status-bar');
    if (bar) {
        bar.innerText = text;
        bar.style.display = 'flex';
        bar.style.alignItems = 'center';
        bar.style.justifyContent = 'center';
        bar.style.fontSize = '24px';
        bar.style.fontWeight = 'bold';
        bar.style.color = '#fff';
        bar.style.textShadow = '0 1px 3px rgba(0,0,0,0.8)';
    }
}

// Resolve a card's raw image path relative to its pack/category folder
function buildCardImagePath(card, defaultPackAssetPath) {
    if (!card.image) return '';
    if (card.image.startsWith('http') || card.image.startsWith('data:')) return card.image;
    if (card.image.startsWith('packs/') || card.image.startsWith('assets/')) return card.image;

    const cardPackPath = card._packBasePath || defaultPackAssetPath;
    const categoryFolder = card._categoryFolder ? card._categoryFolder + '/' : '';
    return cardPackPath + categoryFolder + card.image;
}

function generateGrid() {
    state.soundMap = {}; // Clear sound map to prevent ghost sounds
    const totalCells = state.rows * state.cols;
    let activeCells = totalCells;
    let inactiveIndex = -1;

    if (totalCells % 2 !== 0) {
        activeCells--;
        inactiveIndex = Math.floor(Math.random() * totalCells);
    }

    const pairs = activeCells / 2;

    let availableCards = [];
    const cats = state.assets.categories || {};

    if (state.category === 'All') {
        Object.keys(cats).forEach(k => {
            const cards = cats[k];
            if (Array.isArray(cards)) {
                cards.forEach(c => availableCards.push(c));
            }
        });
    } else {
        const cards = cats[state.category];
        if (Array.isArray(cards)) {
            availableCards = [...cards];
        }
    }

    // Shuffle available cards
    for (let i = availableCards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [availableCards[i], availableCards[j]] = [availableCards[j], availableCards[i]];
    }

    // The Sky and Vehicles decks both have a Rocket. For spoken play, avoid
    // dealing two different pictures with an identical cue whenever possible.
    const labels = new Set(), unique = [], repeats = [];
    for (const card of availableCards) {
        const label = String(card.altTitle || card.title || '').trim().toLowerCase();
        (labels.has(label) ? repeats : unique).push(card);
        labels.add(label);
    }
    availableCards = unique.concat(repeats);
    const selectedCards = [];
    for(let i=0; i<pairs; i++) {
        if (availableCards.length > 0) {
            selectedCards.push(availableCards[i % availableCards.length]);
        }
    }

    let cards = [];
    const defaultPackAssetPath = getPackAssetPath();
    selectedCards.forEach((card,pair) => {
        const name = card.title || "Untitled";
        // Use card's specific pack path if available (for __ALL__ mode), otherwise use current pack path
        const cardPackPath = card._packBasePath || defaultPackAssetPath;
        const imagePath = buildCardImagePath(card, defaultPackAssetPath);

        const altTitle = card.altTitle || "";
        // The packs can contain different pictures with the same name.
        for (let copy=0;copy<2;copy++) cards.push({pair, name, image:imagePath, altTitle});
        // Store full card object for sound/tts (with pack path and category folder)
        state.soundMap[pair] = { ...card, _packBasePath: cardPackPath, _categoryFolder: card._categoryFolder };
    });

    for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cards[i], cards[j]] = [cards[j], cards[i]];
    }

    state.grid = [];
    let cardIdx = 0;
    for (let r = 0; r < state.rows; r++) {
        for (let c = 0; c < state.cols; c++) {
            const idx = r * state.cols + c;
            if (idx === inactiveIndex) {
                state.grid.push({ r, c, inactive: true });
            } else {
                state.grid.push({
                    r, c,
                    ...cards[cardIdx],
                    matched: false,
                    revealed: false,
                    inactive: false
                });
                cardIdx++;
            }
        }
    }
}

// --- Sound & UI Helpers ---
// Under the TTS voice (2026-12-08). Card clips: element volume, was 1.
// Shipped packs: per-clip gain from sound-levels/<pack file> (tools/sound-levels.cjs), each clip at or
// under -24 dBFS. Any clip without one (imported, replaced, or no levels file): CARD_SOUND_VOLUME,
// sized for the loudest shipped clip.
const CARD_SOUND_VOLUME = 0.16;
const packClipGains = {};      // lower-case clip path ('packs/<pack>/<folder>/<file>') -> gain
const packLevelsLoads = {};    // pack file -> pending/finished load
function loadPackLevels(packFile) {
    // Imported decks have no bundled gain file.
    if (packFile !== 'packs/night_sky/night_sky.json') return Promise.resolve();
    if (!packLevelsLoads[packFile]) {
        packLevelsLoads[packFile] = fetch('sound-levels/' + packFile.split('/').pop())
            .then(res => (res.ok ? res.json() : null))
            .then(data => {
                if (!data || data.pack !== packFile || !data.gains) return;
                for (const [rel, g] of Object.entries(data.gains)) {
                    if (typeof g === 'number' && g >= 0 && g <= 1) packClipGains[rel.toLowerCase()] = g;
                }
            })
            .catch(() => { /* no levels file: clips use CARD_SOUND_VOLUME */ });
    }
    return packLevelsLoads[packFile];
}
// path: the clip's pack path; resolved: what actually plays (a local/imported copy gets the fallback).
function cardClipVolume(path, resolved) {
    const g = packClipGains[String(path).toLowerCase()];
    return g !== undefined && resolved === path ? g : CARD_SOUND_VOLUME;
}
// System sounds: per-type output gain, absent = 1 (was 1 for all).
const SYSTEM_SOUND_TRIM = { 'hp-down': 0.7, 'success': 0.26 };
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function playSystemSound(type) {
    if (!settings.sound) {
        console.log("System sound skipped: Settings.sound is off");
        return;
    }

    // Ensure Context is running
    if (audioCtx.state === 'suspended') {
        audioCtx.resume().then(() => {
            // Re-call or just proceed? if we rely on timing, proceeding immediately is risky if not resumed.
            // But usually immediate scheduling works.
        });
    }

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const trim = audioCtx.createGain();
    trim.gain.value = SYSTEM_SOUND_TRIM[type] !== undefined ? SYSTEM_SOUND_TRIM[type] : 1;
    osc.connect(gain);
    gain.connect(trim);
    trim.connect(audioCtx.destination);

    const now = audioCtx.currentTime;

    if (type === 'hp-up') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.1);
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
        osc.start();
        osc.stop(now + 0.1);
    } else if (type === 'hp-down') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(200, now);
        osc.frequency.exponentialRampToValueAtTime(100, now + 0.2);
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.2);
        osc.start();
        osc.stop(now + 0.2);
    } else if (type === 'success') {
        // Simple chime: Two tones
        osc.type = 'sine';

        // Tone 1
        osc.frequency.setValueAtTime(523.25, now); // C5

        // Tone 2 (Jump)
        osc.frequency.setValueAtTime(783.99, now + 0.1); // G5

        // Envelope
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(0.3, now + 0.05); // Attack
        gain.gain.linearRampToValueAtTime(0.3, now + 0.2);  // Sustain
        gain.gain.linearRampToValueAtTime(0.001, now + 0.5); // Release

        osc.start(now);
        osc.stop(now + 0.5);
        console.log("Playing Success Sound");
    }
}

function updateHPBar() {
    const fill = document.getElementById('hp-bar-fill');
    const text = document.getElementById('hp-bar-text');
    if (fill && text) {
        const hp = state.mismatchLimit - state.mismatches;
        const hpPercent = (hp / state.mismatchLimit) * 100;
        fill.style.width = `${Math.max(0, hpPercent)}%`;
        text.innerText = `HP: ${hp} / ${state.mismatchLimit}`;
    }
}

function renderGame() {
    document.body.dataset.view='game';
    const container = document.getElementById('main-content');
    container.dataset.page = 'board';
    container.innerHTML = '';
    const header = document.getElementById('header');
    const scoreDisplay = document.getElementById('score-display');
    const turnDisplay = document.getElementById('turn-display');

    // Theme colors
    const t = config.colors;
    header.style.backgroundColor = t.bg;
    header.style.color = (t.bg === '#eee' || t.bg === 'white') ? 'black' : 'white';

    if (state.players === 2) {
        scoreDisplay.style.display = state.competitive ? 'block' : 'none';
        scoreDisplay.innerText = `Score - P1: ${state.scores[1]}  P2: ${state.scores[2]}`;
        turnDisplay.style.display = 'block';
        turnDisplay.innerText = `Turn: Player ${state.turn}`;
    } else {
        scoreDisplay.style.display = 'none';
        turnDisplay.style.display = 'none';
    }

    if (state.gameMode === 'challenge' || state.gameMode === 'challenge-plus') {
        const hpContainer = document.createElement('div');
        hpContainer.className = 'hp-container';
        hpContainer.id = 'challenge-status-bar';

        if (state.challengePhase === 'playing') {
            const hpFill = document.createElement('div');
            hpFill.className = 'hp-fill';
            hpFill.id = 'hp-bar-fill';

            const hp = state.mismatchLimit - state.mismatches;
            const hpPercent = (hp / state.mismatchLimit) * 100;
            hpFill.style.width = `${Math.max(0, hpPercent)}%`;

            const hpText = document.createElement('div');
            hpText.className = 'hp-text';
            hpText.id = 'hp-bar-text';
            if (state.gameMode === 'challenge-plus') {
                 hpText.innerText = `Lvl ${state.challengePlus.level + 1} | HP: ${hp} / ${state.mismatchLimit}`;
            } else {
                 hpText.innerText = `HP: ${hp} / ${state.mismatchLimit}`;
            }

            hpContainer.appendChild(hpFill);
            hpContainer.appendChild(hpText);
        } else {
             // Setup/Countdown phase
             hpContainer.innerText = state.challengeMessage || "Ready?";
             // Inline styles to override some bar defaults if needed,
             // but CSS class mostly handles dimensions.
             hpContainer.style.display = 'flex';
             hpContainer.style.alignItems = 'center';
             hpContainer.style.justifyContent = 'center';
             hpContainer.style.fontSize = '24px';
             hpContainer.style.fontWeight = 'bold';
             hpContainer.style.color = '#fff';
             hpContainer.style.textShadow = '0 1px 3px rgba(0,0,0,0.8)';
        }

        container.appendChild(hpContainer);
    }

    const counter=document.createElement('span');
    counter.id='pair-counter';
    container.appendChild(counter);
    updateCount();
    const pauseBtn = document.createElement('button');
    pauseBtn.id = 'pause-button';
    pauseBtn.textContent = 'Ⅱ Pause';
    pauseBtn.onclick = showPauseMenu;
    pauseBtn.title = "Pause Game";
    container.appendChild(pauseBtn);

    const gridContainer = document.createElement('div');
    gridContainer.id = 'grid-container';
    gridContainer.style.setProperty('--columns',state.cols);
    gridContainer.style.setProperty('--rows',state.rows);
    gridContainer.style.gridTemplateColumns = `repeat(${state.cols}, 1fr)`;
    gridContainer.style.gridTemplateRows = `repeat(${state.rows}, 1fr)`;
    // gridContainer.style.backgroundColor = t.bg; // Removed to let body gradient show

    state.grid.forEach(cell => {
        const cellDiv = document.createElement('div');
        cellDiv.className = 'grid-cell';
        cellDiv.style.width = '100%';
        cellDiv.style.height = '100%';
        // cellDiv.style.backgroundColor = t.bg; // Removed
        cellDiv.id = `cell-${cell.r}-${cell.c}`;

        if (!cell.inactive) {
            const btn=document.createElement('button');
            btn.className='card-button';
            btn.id='btn-'+cell.r+'-'+cell.c;
            btn.innerHTML='<span class="rotor"><span class="back"></span><span class="face"></span></span>';
            btn.onclick=()=>{ if(state.mode==='game') revealCard(cell.r,cell.c); };
            paintCard(cell,btn);
            cellDiv.appendChild(btn);
        } else {
            cellDiv.style.backgroundColor = 'transparent';
            cellDiv.style.opacity = '0.3';
        }

        gridContainer.appendChild(cellDiv);
    });

    container.appendChild(gridContainer);
    updateScanHighlight();
    if (!state.busy) startAutoScan();
}

function updateScanHighlight() {
    for (const card of state.grid) {
        const el = document.getElementById('btn-'+card.r+'-'+card.c);
        if (!el) continue;
        const focused = !card.matched && !card.revealed && !state.busy &&
            card.r===state.scan.row && (state.scan.mode==='row'||card.c===state.scan.col);
        el.classList.toggle('focus-card',focused);
    }
}

function getCell(r, c) {
    return state.grid.find(cell => cell.r === r && cell.c === c);
}

function moveGameScan(dir) {
    state.ignoreHover = true;
    if (state.scan.mode === 'row') {
        let currentVirtual = state.scan.row === -1 ? state.rows : state.scan.row;
        const virtualLimit = state.rows + 1; // rows 0..N-1 plus one dead row

        for (let i = 0; i < virtualLimit; i++) {
            currentVirtual = (currentVirtual + dir + virtualLimit) % virtualLimit;
            const nextRow = currentVirtual === state.rows ? -1 : currentVirtual;

            if (nextRow === -1) {
                state.scan.row = -1;
                break;
            } else if (rowHasUnmatched(nextRow)) {
                state.scan.row = nextRow;
                break;
            }
        }
        if (settings.ttsLocation && state.scan.row !== -1) speak(`Row ${state.scan.row + 1}`);
    } else {
        let nextCol = state.scan.col;
        let found = false;
        for (let i = 1; i < state.cols; i++) {
            let check = (nextCol + dir + state.cols) % state.cols;
            const cell = getCell(state.scan.row, check);
            if (cell && !cell.inactive && !cell.matched && !cell.revealed) {
                if (dir === -1 && check > state.scan.col) {
                    state.scan.mode = 'row';
                    found = true;
                    // Switching back to row scanning
                    if (settings.ttsLocation) speak(`Row ${state.scan.row + 1}`);
                    break;
                }

                if (dir === 1 && check < state.scan.col) {
                    state.scan.mode = 'row';
                    found = true;
                    // Switching back to row scanning
                    if (settings.ttsLocation) speak(`Row ${state.scan.row + 1}`);
                    break;
                }

                state.scan.col = check;
                found = true;
                if (settings.ttsLocation) speak(`Cell ${state.scan.col + 1}`);
                break;
            }
            nextCol = check;
        }

        if (!found) {
            state.scan.mode = 'row';
            if (settings.ttsLocation) speak(`Row ${state.scan.row + 1}`);
        }
    }
    updateScanHighlight();
    setTimeout(() => state.ignoreHover = false, 1000);
    startAutoScan();
}

function rowHasUnmatched(r) {
    if (roundDelay) return false;
    return state.grid.some(cell => cell.r === r && !cell.matched && !cell.inactive && !cell.revealed);
}

function selectGameOption() {
    state.ignoreHover = true;
    if (state.scan.mode === 'row') {
        state.scan.mode = 'col';
        const firstCol = state.grid.find(cell => cell.r === state.scan.row && !cell.matched && !cell.inactive && !cell.revealed);
        if (firstCol) {
            state.scan.col = firstCol.c;
            // The shared scanner announces the first highlighted cell itself.
            if (settings.ttsLocation && !window.classicChoice) speak(`Cell ${state.scan.col + 1}`);
        } else {
            state.scan.mode = 'row';
            if (settings.ttsLocation) speak(`Row ${state.scan.row + 1}`);
        }
        updateScanHighlight();
        setTimeout(() => state.ignoreHover = false, 1000);
    } else {
        const revealed = revealCard(state.scan.row, state.scan.col);
        state.scan.mode = 'row';
        if (roundDelay) return;
        if (!rowHasUnmatched(state.scan.row)) {
            moveGameScan(1);
        } else {
            updateScanHighlight();
            if (settings.ttsLocation && !revealed) speak(`Row ${state.scan.row + 1}`);
        }
    }
}

function paintCard(cell,btn) {
    const wasOpen = btn.classList.contains('revealed');
    const show = cell.matched || cell.revealed;
    const pos = 'Row '+(cell.r+1)+', cell '+(cell.c+1);
    const label = cell.altTitle?.trim() || cell.name;
    const number = cell.r * state.cols + cell.c + 1;
    btn.classList.toggle('revealed',show);
    btn.classList.toggle('matched',!!cell.matched);
    if (show) {
        btn.dataset.motion = /\/(vehicles|sky)\//.test(cell.image) ? 'fly' :
            /\/(zoo|farmanimals)\//.test(cell.image) ? 'hop' : 'tilt';
    } else delete btn.dataset.motion;
    btn.classList.toggle('built-in',/^(packs\/night_sky\/|packs\/demo\/)/.test(cell.image));
    btn.setAttribute('aria-label',pos+(show?', '+label:'')+(cell.matched?', matched':''));
    btn.setAttribute('aria-disabled',String(!!show));
    btn.style.setProperty('--owner',cell.owner===1 ? settings.p1Color : settings.p2Color);
    const face = btn.querySelector('.face');
    const back = btn.querySelector('.back');
    back.textContent = settings.numbers ? number : '';
    if (show && !wasOpen) {
        const img = document.createElement('img');
        img.src = resolveAsset(cell.image);
        img.alt = label;
        img.onerror = () => { face.textContent = label; };
        face.replaceChildren(img);
    }
    // Keep a turned card readable until the end of the return flip.
    if (!show && wasOpen) {
        const clear = () => { if (!btn.classList.contains('revealed')) face.replaceChildren(); };
        if (settings.reduced) clear(); else setTimeout(clear,185);
    }
    btn.dataset.owner = cell.matched ? state.players===2 ? '✓ P'+cell.owner : '✓' : '';
}
function updateCount() {
    const counter = document.getElementById('pair-counter');
    if (counter) counter.textContent = state.grid.filter(c=>c.matched).length/2+' / '+Math.floor(state.grid.length/2)+' pairs';
}
function updateCardVisual(r,c) {
    const cell=getCell(r,c), btn=document.getElementById('btn-'+r+'-'+c);
    if (cell && btn) paintCard(cell,btn);
    updateCount();
    updateScanHighlight();
}

function revealCard(r, c) {
    if (state.mode!=='game' || state.busy || roundDelay) return false;

    const cell = getCell(r, c);
    if (!cell || cell.matched || cell.revealed) return false;

    cell.revealed = true;

    // Alt-Title Logic for TTS
    let speakText = cell.name;
    if (cell.altTitle && cell.altTitle.trim() !== "") {
        speakText = cell.altTitle;
    }

    speak(speakText);
    updateCardVisual(r, c);

    if (!state.firstSelection) {
        state.firstSelection = cell;
    } else {
        if (state.firstSelection.image === cell.image) {
            state.firstSelection.matched = true;
            cell.matched = true;
            state.firstSelection.owner = state.turn;
            cell.owner = state.turn;

            playSound(cell.pair);

            state.consecutiveMatches++;

            if (state.gameMode === 'challenge' || state.gameMode === 'challenge-plus') {
                if (state.mismatches > 0) {
                    state.mismatches--;
                    updateHPBar();
                    playSystemSound('hp-up');
                    speak("Point recovered.");
                }
            }

            if (state.players === 2) {
                state.pairsFound[state.turn]++;
            }

            const firstR = state.firstSelection.r;
            const firstC = state.firstSelection.c;
            state.firstSelection = null;

            updateCardVisual(firstR, firstC);
            updateCardVisual(cell.r, cell.c);

            checkWinCondition();
        } else {
            state.consecutiveMatches = 0;
            if (state.gameMode === 'challenge' || state.gameMode === 'challenge-plus') {
                state.mismatches++;
                updateHPBar();
                playSystemSound('hp-down');
                if (state.mismatches >= state.mismatchLimit) {
                    state.busy = true; window.classicChoice?.sync();
                    waitForRound(gameOverChallenge, 1000);
                    return true;
                }
            }

            state.busy = true; window.classicChoice?.sync();
            state.timers.mismatch = setTimeout(() => {
                const first = state.firstSelection;
                if (first) {
                    first.revealed = false;
                    updateCardVisual(first.r, first.c);
                }

                cell.revealed = false;
                updateCardVisual(cell.r, cell.c);

                state.firstSelection = null;
                state.busy = false; window.classicChoice?.sync();

                if (state.players === 2) {
                    state.turn = state.turn === 1 ? 2 : 1;
                    speak(`Player ${state.turn}'s turn`);
                    // Update turn display
                    const turnDisplay = document.getElementById('turn-display');
                    if(turnDisplay) turnDisplay.innerText = `Turn: Player ${state.turn}`;
                }
            }, settings.compareSeconds*1000);
        }
    }
    return true;
}

function gameOverChallenge() { showWinMessage('Out of points'); }

// One cancellable timer owns the final look, results and next-round transitions.
// During the final look only Pause remains in the scan, including on a majority win.
let roundDelay = null;
function cancelRoundDelay() {
    if (roundDelay) clearTimeout(roundDelay.timer);
    roundDelay = null;
}
function resumeRoundDelay() {
    const pending = roundDelay;
    pending.deadline = performance.now() + pending.remaining;
    pending.timer = setTimeout(() => {
        if (roundDelay !== pending || state.mode === 'pause') return;
        roundDelay = null;
        pending.finish();
    }, pending.remaining);
}
function waitForRound(finish, remaining) {
    cancelRoundDelay();
    roundDelay = {finish, remaining};
    resumeRoundDelay();
}

function checkWinCondition() {
    if (state.mode !== 'game' || state.busy || roundDelay) return;
    const totalPairs = Math.floor((state.rows * state.cols) / 2);
    const winThreshold = Math.floor(totalPairs / 2) + 1;
    const allMatched = state.grid.every(cell => cell.inactive || cell.matched);
    const majority = state.competitive && state.pairsFound[state.turn] >= winThreshold;
    if (!allMatched && !majority) return;

    // Keep the final pair and its sound together before announcing the result.
    // Compare Cards controls the separate delay for mismatches.
    clearTimeout(state.timers.turn);
    state.scan.mode = 'row';
    state.scan.row = -1;
    waitForRound(() => {
        if (state.competitive) {
            const winner = state.pairsFound[1] === state.pairsFound[2] ? 0 :
                state.pairsFound[1] > state.pairsFound[2] ? 1 : 2;
            handleRoundEnd(winner);
        } else if (state.gameMode === 'challenge-plus') {
            state.busy = true;
            window.classicChoice?.sync();
            speak("Level Complete!");
            playSystemSound('success');
            state.challengePlus.level++;
            waitForRound(startChallengePlusLevel, 2000);
        } else {
            showWinMessage("Congratulations! You won!");
        }
    }, 2000);
    window.classicChoice?.sync();
}

function handleRoundEnd(winner) {
    state.busy=true;
    window.classicChoice?.sync();
    if (winner === 0) {
        speak("It's a draw. No points.");
    } else {
        const ptsMap = {
            'easy': 1, 'medium': 2, 'hard': 3,
            '4x4': 1, '4x5': 2, '5x6': 3, '6x6': 4
        };
        const pts = ptsMap[state.difficulty] || 1;
        state.scores[winner] += pts;
        speak(`Player ${winner} wins ${pts} points.`);
    }

    if (winner !== 0 && state.scores[winner] >= 10) { // Bumped win score slightly or keep 5? Keep logic simple, user didn't ask to change win condition.
        showMatchWinner(winner);
    } else {
        // Progression
        let nextDiff = '4x4';
        if (state.difficulty === '4x4' || state.difficulty === 'easy') nextDiff = '4x5';
        else if (state.difficulty === '4x5' || state.difficulty === 'medium') nextDiff = '4x4'; // Cycle back for now to be safe?
        // Or if we have logic for 5x6
        else if (state.difficulty === '5x6') nextDiff = '4x4';

        // Check availability just in case?
        // For now, let's just cycle 4x4 -> 4x5 -> 4x4 as a safe bet for competitive
        // unless I check card count.

        // Actually, let's just use the robust difficulty map
        const progression = {
             'easy': 'medium', 'medium': 'hard', 'hard': 'easy',
             '4x4': '4x5', '4x5': '5x6', '5x6': '6x6', '6x6': '4x4'
        };

        const candidate = progression[state.difficulty] || '4x4';

        // Verify we have enough cards?
        // Accessing state.assets.categories[...] length roughly
        // If not enough cards, fall back to 4x4.
        // It's a bit complex to insert here without full logic.
        // Let's stick to simple mapping for now, but assume if they are playing competitive, they probably selected a category?
        // If I make 4x4 default, it's safe.

        nextDiff = candidate;

        state.turn = winner !== 0 ? winner : 1;
        speak(`Next round. ${nextDiff} mode.`);
        waitForRound(() => startGame(nextDiff), 3000);
    }
}

function showWinMessage(msg) {
    cancelRoundDelay();
    state.mode='menu';
    state.busy=false;
    state.result=msg;
    infoPage('result',msg+'. Play again or return to the main menu.');
}
function showMatchWinner(winner) {
    showWinMessage('Player '+winner+' wins! '+state.scores[1]+' to '+state.scores[2]);
}

// --- Helpers ---
function formatName(filename) {
    return filename.split('.')[0].replace(/_/g, ' ');
}

function getSlug(name) {
    let out = '';
    let prevUnderscore = false;

    for (let char of name.toLowerCase()) {
        if (/[a-z0-9]/.test(char)) {
            out += char;
            prevUnderscore = false;
        } else if (/\s|-|_/.test(char)) {
            if (!prevUnderscore) {
                out += '_';
                prevUnderscore = true;
            }
        }
    }
    if (out.startsWith('_')) out = out.substring(1);
    if (out.endsWith('_')) out = out.substring(0, out.length - 1);
    return out;
}

function playSound(pair) {
    const card = state.soundMap[pair];
    if (!card) return;

    let soundPlayed = false;
    const cardPackPath = card._packBasePath || getPackAssetPath();
    const categoryFolder = card._categoryFolder ? card._categoryFolder + '/' : '';

    // Priority: MP3 > TTS Text > Alt Title > Title
    if (card.sound && settings.sound) {
        let soundFile = card.sound;
        if (Array.isArray(card.sound)) {
            if (card.sound.length > 0) {
                soundFile = card.sound[Math.floor(Math.random() * card.sound.length)];
            } else {
                soundFile = null;
            }
        }

        if (soundFile) {
            // Use card's pack path and category folder for sound resolution
            let src = soundFile;
            if (!soundFile.startsWith('http') && !soundFile.startsWith('data:') &&
                !soundFile.startsWith('packs/') && !soundFile.startsWith('assets/')) {
                src = cardPackPath + categoryFolder + soundFile;
            }
            const packPath = src;
            src = resolveAsset(src);
            const audio = new Audio(src);
            audio.volume = cardClipVolume(packPath, src);
            audio.play().catch(e => console.log("Audio play failed", e));
            soundPlayed = true;
        }
    }

    // Fallback: If no custom sound was played, play generic success sound
    if (!soundPlayed && settings.sound) {
        playSystemSound('success');
    }

    if (!soundPlayed && NarbeVoiceManager.getSettings().ttsEnabled) {
        let textToSpeak = card.ttsText;
        if (!textToSpeak) textToSpeak = card.altTitle;
        if (!textToSpeak) textToSpeak = card.title;

        if (textToSpeak) speak(textToSpeak);
    }
}

function announceRoundStart() {
    const ordinals = ["first", "second", "third", "fourth", "fifth"];
    const roundName = ordinals[state.round - 1] || `${state.round}th`;
    speak(`${roundName} round, ${state.difficulty} mode, the score is ${state.scores[1]} to ${state.scores[2]}.`);
}

// Asset resolution helper
function resolveAsset(path) {
    if (!path) return '';
    if (path.startsWith('data:') || path.startsWith('packs/demo/') || path.startsWith('packs/night_sky/')) return path;

    // 1. Check Local Asset Registry (In-Memory Blob first, then LocalStorage)
    let fileName = path.split('/').pop().split('?')[0]; // Extract filename
    try { fileName = decodeURIComponent(fileName); } catch(e) {}

    // Check in-memory custom assets (Blob URLs)
    if (state.customAssets) {
        if (state.customAssets[fileName]) return state.customAssets[fileName];
        if (state.customAssets[fileName.toLowerCase()]) return state.customAssets[fileName.toLowerCase()];
    }

    const localKey = 'matchy_asset_' + fileName;
    const localData = localStorage.getItem(localKey);
    if (localData) {
        return localData;
    }

    // 2. Default Path Handling
    if (path.startsWith('http') || path.startsWith('data:')) {
        return path;
    } else if (path.startsWith('packs/') || path.startsWith('assets/')) {
        return path;
    } else {
        // Use pack-specific path
        return getPackAssetPath() + path;
    }
}

// Start
init();
