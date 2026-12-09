(() => {
    const suits = [
        { id: 'spade', symbol: '♠', red: false },
        { id: 'heart', symbol: '♥', red: true },
        { id: 'club', symbol: '♣', red: false },
        { id: 'diamond', symbol: '♦', red: true }
    ];
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const achievements = [
        { id: 'join', title: 'welcome!', description: '豚の尻尾に参加する' },
        { id: 'win-1', title: '運がいいみたい', description: '初めて勝利する' },
        { id: 'win-10', title: '強運', description: '10勝利する' },
        { id: 'win-50', title: '豪運', description: '50勝利する' },
        { id: 'win-100', title: '素晴らしい運', description: '100勝利する' },
        { id: 'online-win-1', title: 'ネットの戦いへようこそ!', description: 'オンラインで1勝利する' },
        { id: 'online-win-10', title: '誰かとの勝負', description: 'オンラインで10勝利する' },
        { id: 'online-win-50', title: '神に好かれてる？', description: 'オンラインで50勝利する' },
        { id: 'online-win-100', title: '運頼み', description: 'オンラインで100勝利する' },
        { id: 'win-500', title: 'スーパー・メガ・ラック', description: '500勝利する' }
    ];
    let room = null;
    let directoryRef = null;
    let directoryListener = null;
    let requestPending = false;
    let cpuTimer = null;
    let adminModeEnabled = false;

    function database() {
        if (!window.firebase?.apps?.length) throw new Error('Firebaseを読み込めません。ページを再読み込みしてください。');
        return window.firebase.database();
    }

    async function getUser() {
        return window.getOnlineFirebaseUser();
    }

    function name() {
        const input = document.getElementById('pigtail-name');
        const value = input.value.trim().slice(0, 16);
        if (!value) throw new Error('プレイヤー名を入力してください。');
        input.value = value;
        localStorage.setItem('pigtail-player-name', value);
        return value;
    }

    function makeDeck() {
        const deck = [];
        suits.forEach(suit => ranks.forEach(rank =>
            deck.push({ suit: suit.id, symbol: suit.symbol, rank, red: suit.red })));
        for (let i = deck.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [deck[i], deck[j]] = [deck[j], deck[i]];
        }
        return deck;
    }

    function createCard(card) {
        const element = document.createElement('div');
        element.className = `pigtail-card${card.red ? ' red' : ''}`;
        const character = window.getPigTailCharacterCard?.(card.rank);
        if (character) {
            const image = document.createElement('img');
            image.src = character.src.normalize('NFD');
            image.alt = character.name;
            image.style.cssText = 'width:58px;height:58px;object-fit:contain';
            element.append(document.createTextNode(card.rank), image);
        } else {
            element.textContent = `${card.rank}${card.symbol}`;
        }
        return element;
    }

    function setStatus(message) {
        const lobby = document.getElementById('pigtail-lobby-status');
        const game = document.getElementById('pigtail-status');
        if (lobby) lobby.textContent = message;
        if (game) game.textContent = message;
    }

    function unlockedAchievements() {
        return JSON.parse(localStorage.getItem('pigtail-achievements-v1') || '[]')
            .filter(id => achievements.some(achievement => achievement.id === id));
    }

    function renderAchievements() {
        const unlocked = unlockedAchievements();
        document.getElementById('pigtail-achievement-open').textContent =
            `実績 ${unlocked.length}/${achievements.length}`;
        renderAchievementDisplayButtons();
        const list = document.getElementById('pigtail-achievement-list');
        list.replaceChildren();
        achievements.forEach(achievement => {
            const item = document.createElement('li');
            item.textContent = `${achievement.title} — ${unlocked.includes(achievement.id) ? '獲得済み' : '未獲得'}：${achievement.description}`;
            list.append(item);
        });
    }

    function selectedAchievement() {
        const id = localStorage.getItem('pigtail-selected-achievement-v1') || '';
        return unlockedAchievements().includes(id) ? id : '';
    }

    function renderAchievementDisplayButtons() {
        const container = document.getElementById('pigtail-achievement-display-buttons');
        container.replaceChildren();
        const unlocked = unlockedAchievements();
        [{ id: '', title: '表示しない' }, ...achievements].forEach(achievement => {
            const button = document.createElement('button');
            button.type = 'button';
            const isUnlocked = !achievement.id || unlocked.includes(achievement.id);
            button.textContent = achievement.id
                ? `${isUnlocked ? '✓' : '🔒'} ${achievement.title}`
                : achievement.title;
            button.disabled = !isUnlocked;
            button.setAttribute('aria-pressed', String(selectedAchievement() === achievement.id));
            button.addEventListener('click', () => selectAchievement(achievement.id));
            container.append(button);
        });
    }

    function selectAchievement(id) {
        if (id && !unlockedAchievements().includes(id)) return;
        localStorage.setItem('pigtail-selected-achievement-v1', id);
        renderAchievementDisplayButtons();
        if (!room?.public?.players?.[room.uid]) return;
        room.public.players[room.uid].achievement = id || null;
        render(room.public);
        if (room.isCpuGame) return;
        room.publicRef.child(`players/${room.uid}/achievement`).set(id || null).catch(error => {
            console.error('豚の尻尾の実績表示を同期できませんでした。', error);
            setStatus(`実績表示の同期に失敗しました: ${error.message}`);
        });
    }

    function awardAchievement(id) {
        const unlocked = unlockedAchievements();
        if (unlocked.includes(id)) return false;
        const achievement = achievements.find(item => item.id === id);
        if (!achievement) return false;
        unlocked.push(id);
        localStorage.setItem('pigtail-achievements-v1', JSON.stringify(unlocked));
        renderAchievements();
        document.getElementById('pigtail-achievement-notice').textContent =
            `実績「${achievement.title}」を獲得しました。`;
        return true;
    }

    function victoryCounts() {
        const counts = JSON.parse(localStorage.getItem('shared-game-victory-counts-v1') || '{}');
        return {
            total: Number.isSafeInteger(counts.pigtail) && counts.pigtail >= 0 ? counts.pigtail : 0,
            online: Number.isSafeInteger(counts.pigtailOnline) && counts.pigtailOnline >= 0
                ? counts.pigtailOnline : 0
        };
    }

    function adminElement(id) {
        return document.getElementById(`pigtail-admin-${id}`);
    }

    function setAdminStatus(message) {
        adminElement('status').textContent = message;
    }

    function toggleAdminPanel() {
        if (adminModeEnabled) {
            adminModeEnabled = false;
            adminElement('settings').hidden = true;
            adminElement('toggle').textContent = '管理者モード';
            setAdminStatus('管理者モードを終了しました。');
            return;
        }
        const login = adminElement('login');
        login.hidden = !login.hidden;
        if (!login.hidden) adminElement('code').focus();
    }

    function unlockAdminMode() {
        const input = adminElement('code');
        if (!window.verifyAdminAccessCode?.(input.value)) {
            input.value = '';
            input.setCustomValidity('管理コードが違います。');
            input.reportValidity();
            input.setCustomValidity('');
            return;
        }
        input.value = '';
        adminModeEnabled = true;
        adminElement('login').hidden = true;
        adminElement('settings').hidden = false;
        adminElement('total-wins').value = String(victoryCounts().total);
        adminElement('online-wins').value = String(victoryCounts().online);
        adminElement('toggle').textContent = '管理者モード: ON';
        setAdminStatus('管理者モードを有効にしました。');
    }

    function setAdminVictoryCount(kind) {
        if (!adminModeEnabled) {
            setAdminStatus('管理者認証後に操作してください。');
            return;
        }
        const isOnline = kind === 'online';
        const input = adminElement(isOnline ? 'online-wins' : 'total-wins');
        const count = Number(input.value);
        if (!input.value.trim() || !Number.isSafeInteger(count) || count < 0) {
            setAdminStatus('勝利数は0以上の整数で入力してください。');
            return;
        }
        try {
            if (isOnline) {
                window.setPigTailOnlineVictoryCount(count);
            } else {
                window.setSharedGameVictoryCount('pigtail', count);
            }
        } catch (error) {
            setAdminStatus(error.message || '勝利数を変更できませんでした。');
            return;
        }
        awardWinMilestones();
        renderAchievements();
        setAdminStatus(`${isOnline ? 'オンライン' : '累計'}勝利数を${count}に変更しました。`);
    }

    function awardWinMilestones() {
        const counts = victoryCounts();
        [[1, 'win'], [10, 'win'], [50, 'win'], [100, 'win'], [500, 'win']]
            .filter(([target]) => counts.total >= target)
            .forEach(([target]) => awardAchievement(`win-${target}`));
        [1, 10, 50, 100]
            .filter(target => counts.online >= target)
            .forEach(target => awardAchievement(`online-win-${target}`));
    }

    function joinGame() {
        awardAchievement('join');
        awardWinMilestones();
    }

    function render(data) {
        document.getElementById('pigtail-setup').hidden = Boolean(room);
        document.getElementById('pigtail-game').hidden = !room;
        if (!room || !data) return;

        const directoryNotice = room.directoryWarning ? ` ${room.directoryWarning}` : '';
        const players = data.players || {};
        const order = data.playerOrder || [];
        const container = document.getElementById('pigtail-players');
        container.replaceChildren();
        order.forEach(uid => {
            const player = players[uid];
            if (!player) return;
            const element = document.createElement('div');
            element.className = `pigtail-player${data.game?.turnUid === uid && data.status === 'playing' ? ' active' : ''}`;
            const identity = window.createOnlinePlayerIdentity(player.name || 'プレイヤー', player.avatar);
            const achievement = achievements.find(item => item.id === player.achievement);
            if (achievement) {
                const badge = document.createElement('span');
                badge.className = 'poker-achievement-badge';
                badge.textContent = achievement.title;
                identity.name.append(badge);
            }
            const captured = Number.isSafeInteger(player.captured) && player.captured >= 0
                ? player.captured : 0;
            element.append(identity.element, document.createElement('br'), document.createTextNode(`${captured}枚`));
            container.append(element);
        });

        const ringCards = data.game?.ring || [];
        const ringLength = ringCards.length;
        const ringContainer = document.getElementById('pigtail-ring-cards');
        const table = document.getElementById('pigtail-table');
        ringContainer.replaceChildren();
        const radius = table.clientWidth * 0.43;
        const canChooseCard = data.status === 'playing'
            && data.game?.turnUid === room.uid && !requestPending;
        const cardWidth = Math.max(24, Math.min(36, table.clientWidth * 0.06));
        ringCards.forEach((card, index) => {
            const angle = (2 * Math.PI * index / ringLength) - Math.PI / 2;
            const cardBack = window.createCardDOM({ faceUp: false });
            const cardButton = document.createElement('button');
            cardButton.type = 'button';
            cardButton.className = 'card back pigtail-ring-card';
            cardButton.disabled = !canChooseCard;
            cardButton.setAttribute('aria-label', `円の${index + 1}枚目のカードをめくる`);
            cardButton.title = `円の${index + 1}枚目をめくる`;
            const slotWidth = ringLength > 1
                ? 2 * radius * Math.sin(Math.PI / ringLength) - 2
                : cardWidth;
            cardButton.style.width = `${Math.max(12, Math.min(cardWidth, slotWidth))}px`;
            cardButton.style.left = `${table.clientWidth / 2 + Math.cos(angle) * radius}px`;
            cardButton.style.top = `${table.clientHeight / 2 + Math.sin(angle) * radius}px`;
            cardButton.style.transform = `translate(-50%, -50%) rotate(${angle * 180 / Math.PI + 90}deg)`;
            while (cardBack.firstChild) cardButton.append(cardBack.firstChild);
            cardButton.addEventListener('click', () => window.flipPigTailCard(index));
            ringContainer.append(cardButton);
        });
        document.getElementById('pigtail-ring-count').textContent = `残り${ringLength}枚`;
        const pile = document.getElementById('pigtail-pile');
        pile.replaceChildren();
        const top = data.game?.pile?.length ? data.game.pile[data.game.pile.length - 1] : null;
        if (top) pile.append(createCard(top));
        else pile.textContent = '場札なし';
        document.getElementById('pigtail-rule-display').textContent =
            `回収条件: ${data.captureRule === 'rank' ? '同じ数字' : '同じマーク'}`;

        const turn = document.getElementById('pigtail-turn');
        turn.disabled = data.status !== 'playing' || data.game?.turnUid !== room.uid || requestPending;
        const start = document.getElementById('pigtail-start');
        start.hidden = !room.isHost || data.status !== 'waiting';
        start.disabled = order.length < 2 || order.length > 6;

        if (data.status === 'waiting') {
            setStatus(`参加者 ${order.length}/6人。ホストが開始を待っています。${directoryNotice}`);
        } else if (data.status === 'playing') {
            const message = data.game?.lastAction
                || `${players[data.game?.turnUid]?.name || 'プレイヤー'}の番です。`;
            setStatus(`${message}${directoryNotice}`);
            scheduleCpuTurn();
        } else if (data.status === 'finished') {
            clearTimeout(cpuTimer);
            cpuTimer = null;
            const winnerUids = data.game?.winnerUids || [];
            const names = winnerUids
                .map(uid => players[uid]?.name).filter(Boolean).join('・');
            if (winnerUids.includes(room.uid) && window.recordCardGameVictory) {
                const recorded = window.recordCardGameVictory('pigtail', room.id, !room.isCpuGame);
                if (recorded) awardWinMilestones();
            }
            setStatus(names ? `${names}の勝ち！` : '対戦が終了しました。');
        }
    }

    function advanceTurn(current, uid, cardIndex = 0) {
        if (!current || current.status !== 'playing' || current.game?.turnUid !== uid) return null;
        const game = current.game;
        const ring = [...(game.ring || [])];
        if (!ring.length || !Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= ring.length) {
            return null;
        }
        const pile = [...(game.pile || [])];
        const [card] = ring.splice(cardIndex, 1);
        const previous = pile[pile.length - 1];
        pile.push(card);
        const players = { ...(current.players || {}) };
        const captureRule = current.captureRule === 'rank' ? 'rank' : 'suit';
        const isCapture = previous && (captureRule === 'rank'
            ? previous.rank === card.rank
            : previous.suit === card.suit);
        let lastAction = `${players[uid]?.name || 'プレイヤー'}が${card.rank}${card.symbol}をめくりました。`;
        if (isCapture) {
            players[uid] = {
                ...players[uid],
                captured: (players[uid]?.captured || 0) + pile.length
            };
            lastAction = `${players[uid].name}が${captureRule === 'rank' ? '同じ数字' : '同じマーク'}で場札${pile.length}枚を回収しました。`;
            pile.length = 0;
        }
        const order = current.playerOrder || [];
        let winnerUids = [];
        const turnIndex = order.indexOf(uid);
        const nextUid = order[(turnIndex + 1) % order.length];
        if (!ring.length) {
            const minimum = Math.min(...order.map(playerUid => players[playerUid]?.captured || 0));
            winnerUids = order.filter(playerUid =>
                (players[playerUid]?.captured || 0) === minimum);
        }
        return {
            ...current,
            status: ring.length ? 'playing' : 'finished',
            players,
            game: {
                ring,
                pile,
                turnUid: ring.length ? nextUid : null,
                winnerUids,
                lastAction
            }
        };
    }

    function scheduleCpuTurn() {
        if (!room?.isCpuGame || room.public?.status !== 'playing'
            || room.public.game?.turnUid === room.uid || cpuTimer) return;
        cpuTimer = setTimeout(() => {
            cpuTimer = null;
            if (!room?.isCpuGame || room.public?.status !== 'playing') return;
            const cpuUid = room.public.game?.turnUid;
            const next = advanceTurn(room.public, cpuUid);
            if (next) {
                room.public = next;
                render(room.public);
            }
        }, 700);
    }

    function attach(roomData) {
        room = roomData;
        joinGame();
        room.publicRef = room.roomRef.child('public');
        room.publicRef.on('value', snapshot => {
            room.public = snapshot.val();
            render(room.public);
        });
        room.publicRef.child(`players/${room.uid}/connected`).onDisconnect().set(false);
        const status = room.isHost ? '部屋を作成しました。参加者を待っています。' : '部屋に参加しました。';
        const notice = room.directoryWarning ? ` ${room.directoryWarning}` : '';
        setStatus(`${status}${notice}`);
    }

    function roomDirectoryError(error) {
        console.error('豚の尻尾部屋一覧の取得に失敗しました。', error);
        setStatus('部屋一覧を取得できません。Firebaseルールを最新版にしてから再読み込みしてください。');
    }

    function firebaseErrorMessage(error, action) {
        const code = String(error?.code || error?.message || '');
        if (/permission_denied/i.test(code)) {
            return 'Firebaseの権限が拒否しました。Realtime Databaseに最新版のdatabase.rules.jsonを設定して「公開」してください。';
        }
        return error?.message || `豚の尻尾の${action}に失敗しました。`;
    }

    function renderDirectory(snapshot) {
        const list = document.getElementById('pigtail-room-list');
        list.replaceChildren();
        const rooms = [];
        snapshot.forEach(child => {
            const data = child.val();
            if (data?.status === 'waiting' && data.playerCount >= 1 && data.playerCount < 6) {
                rooms.push({ id: child.key, ...data });
            }
        });
        rooms.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        if (!rooms.length) {
            list.innerHTML = '<li>現在、参加できる部屋はありません。</li>';
            return;
        }
        rooms.forEach(data => {
            const item = document.createElement('li');
            const button = document.createElement('button');
            button.type = 'button';
            button.disabled = requestPending;
            const host = window.createOnlinePlayerIdentity(
                `${data.hostName || 'プレイヤー'}の部屋`, data.hostAvatar
            );
            button.append(host.element);
            button.addEventListener('click', () => joinPigTailRoom(data.id));
            item.append(button, document.createTextNode(` ${data.playerCount}/6人・募集中`));
            list.append(item);
        });
    }

    window.startPigTail = function () {
        window.closePlayerAvatarSelector?.();
        document.getElementById('start-screen').hidden = true;
        document.getElementById('pigtail-screen').hidden = false;
        document.body.classList.add('pigtail-mode');
        document.body.classList.remove('poker-mode', 'blackjack-mode', 'daifugo-mode');
        ['poker-screen', 'blackjack-screen', 'daifugo-screen'].forEach(id => {
            const element = document.getElementById(id);
            if (element) element.hidden = true;
        });
        window.setGameContentInert?.(false);
        document.getElementById('pigtail-name').value =
            localStorage.getItem('pigtail-player-name') || '';
        window.renderSharedVictoryCounts?.();
        renderAchievements();
        document.getElementById('pigtail-setup').hidden = false;
        document.getElementById('pigtail-game').hidden = true;
        startPigTailRoomDirectoryListener();
    };

    window.startPigTailCpuGame = function () {
        try {
            window.stopPigTailRoomDirectoryListener();
            const playerName = name();
            const cpuCount = Number(document.getElementById('pigtail-cpu-count').value);
            const captureRule = document.getElementById('pigtail-capture-rule').value;
            if (!Number.isInteger(cpuCount) || cpuCount < 1 || cpuCount > 5) {
                throw new Error('CPU人数は1〜5人から選んでください。');
            }
            if (!['suit', 'rank'].includes(captureRule)) {
                throw new Error('回収条件を選択してください。');
            }
            const players = {
                human: {
                    name: playerName,
                    avatar: window.getSelectedOnlinePlayerAvatar?.() || '',
                    captured: 0,
                    connected: true,
                    achievement: selectedAchievement() || null
                }
            };
            const playerOrder = ['human'];
            for (let index = 1; index <= cpuCount; index++) {
                const uid = `cpu${index}`;
                players[uid] = { name: `CPU ${index}`, captured: 0, connected: true };
                playerOrder.push(uid);
            }
            room = {
                id: `cpu-${Date.now()}-${Math.random().toString(36).slice(2)}`,
                uid: 'human',
                isHost: false,
                isCpuGame: true,
                public: {
                    status: 'playing',
                    captureRule,
                    players,
                    playerOrder,
                    game: { ring: makeDeck(), pile: [], turnUid: 'human', winnerUids: [] }
                }
            };
            joinGame();
            render(room.public);
        } catch (error) {
            console.error('豚の尻尾CPU戦を開始できませんでした。', error);
            setStatus(error.message || 'CPU戦を開始できませんでした。');
        }
    };

    async function startPigTailRoomDirectoryListener() {
        try {
            await getUser();
            if (directoryListener) return;
            directoryRef = database().ref('pigtailRoomDirectory')
                .orderByChild('status').equalTo('waiting');
            directoryListener = snapshot => renderDirectory(snapshot);
            directoryRef.on('value', directoryListener, roomDirectoryError);
        } catch (error) {
            roomDirectoryError(error);
        }
    }

    window.stopPigTailRoomDirectoryListener = function () {
        if (directoryRef && directoryListener) directoryRef.off('value', directoryListener);
        directoryRef = null;
        directoryListener = null;
    };

    window.refreshPigTailRoomDirectory = async function () {
        try {
            await getUser();
            const snapshot = await database().ref('pigtailRoomDirectory')
                .orderByChild('status').equalTo('waiting').once('value');
            renderDirectory(snapshot);
        } catch (error) {
            roomDirectoryError(error);
        }
    };

    window.createPigTailRoom = async function () {
        if (requestPending || room) return;
        requestPending = true;
        document.getElementById('pigtail-create-room').disabled = true;
        try {
            const user = await getUser();
            const playerName = name();
            const roomId = database().ref('pigtailRooms').push().key;
            if (!roomId) throw new Error('部屋を作成できませんでした。');
            const captureRule = document.getElementById('pigtail-capture-rule').value;
            if (!['suit', 'rank'].includes(captureRule)) {
                throw new Error('回収条件を選択してください。');
            }
            const roomRef = database().ref(`pigtailRooms/${roomId}`);
            const data = {
                status: 'waiting',
                captureRule,
                hostUid: user.uid,
                hostName: playerName,
                hostAvatar: window.getSelectedOnlinePlayerAvatar?.() || '',
                createdAt: firebase.database.ServerValue.TIMESTAMP,
                players: {
                    [user.uid]: {
                        name: playerName,
                        avatar: window.getSelectedOnlinePlayerAvatar?.() || '',
                        captured: 0,
                        connected: true,
                        achievement: selectedAchievement() || null
                    }
                },
                playerOrder: [user.uid],
                game: { ring: [], pile: [], turnUid: null, winnerUids: [] }
            };
            const result = await roomRef.child('public').transaction(
                current => current === null ? data : undefined, undefined, false);
            if (!result.committed) throw new Error('部屋を作成できませんでした。');
            const directory = database().ref(`pigtailRoomDirectory/${roomId}`);
            try {
                await directory.set({
                    hostUid: user.uid,
                    hostName: playerName,
                    hostAvatar: window.getSelectedOnlinePlayerAvatar?.() || '',
                    status: 'waiting',
                    createdAt: firebase.database.ServerValue.TIMESTAMP, playerCount: 1
                });
                await directory.onDisconnect().remove();
            } catch (directoryError) {
                await roomRef.remove().catch(() => {});
                throw directoryError;
            }
            attach({ id: roomId, roomRef, directoryRef: directory, uid: user.uid, isHost: true, name: playerName });
        } catch (error) {
            console.error('豚の尻尾部屋を作成できませんでした。', error);
            setStatus(error.message || '部屋作成に失敗しました。');
        } finally {
            requestPending = false;
            document.getElementById('pigtail-create-room').disabled = false;
            refreshPigTailRoomDirectory();
        }
    };

    window.joinPigTailRoom = async function (roomId) {
        if (requestPending || room || !roomId) return;
        requestPending = true;
        try {
            const user = await getUser();
            const playerName = name();
            const publicRef = database().ref(`pigtailRooms/${roomId}/public`);
            const snapshot = await publicRef.once('value');
            const previous = snapshot.val();
            if (!previous) throw new Error('部屋が見つかりません。');
            const result = await publicRef.transaction(current => {
                const latest = current || previous;
                if (!latest || latest.status !== 'waiting') return;
                const players = { ...(latest.players || {}) };
                if (Object.keys(players).length >= 6) return;
                players[user.uid] = {
                    name: playerName,
                    avatar: window.getSelectedOnlinePlayerAvatar?.() || '',
                    captured: 0,
                    connected: true,
                    achievement: selectedAchievement() || null
                };
                return {
                    ...latest,
                    players,
                    playerOrder: [...(latest.playerOrder || []), user.uid]
                };
            }, undefined, false);
            if (!result.committed) throw new Error('部屋が満員か、募集を終了しています。');
            const directory = database().ref(`pigtailRoomDirectory/${roomId}`);
            let directoryWarning = '';
            try {
                await directory.child('playerCount').set(
                    Object.keys(result.snapshot.val().players || {}).length);
            } catch (error) {
                console.error('豚の尻尾部屋一覧の参加人数を更新できませんでした。', error);
                const detail = /permission_denied/i.test(String(error?.code || error?.message || ''))
                    ? 'Firebaseルールを最新版に更新してください。'
                    : error?.message || 'Firebaseの接続を確認してください。';
                directoryWarning = `（部屋には参加しましたが、一覧の人数表示を更新できませんでした。${detail}）`;
            }
            attach({
                id: roomId,
                roomRef: database().ref(`pigtailRooms/${roomId}`),
                directoryRef: directory,
                uid: user.uid,
                isHost: previous.hostUid === user.uid,
                name: playerName,
                directoryWarning
            });
        } catch (error) {
            console.error('豚の尻尾部屋への参加に失敗しました。', error);
            setStatus(firebaseErrorMessage(error, '部屋参加'));
        } finally {
            requestPending = false;
            refreshPigTailRoomDirectory();
        }
    };

    window.startPigTailOnlineGame = async function () {
        if (!room?.isHost || room.public?.status !== 'waiting') return;
        try {
            await room.publicRef.transaction(current => {
                if (!current || current.status !== 'waiting') return;
                const order = (current.playerOrder || []).filter(uid => current.players?.[uid]?.connected !== false);
                if (order.length < 2 || order.length > 6) return;
                return {
                    ...current,
                    status: 'playing',
                    playerOrder: order,
                    game: { ring: makeDeck(), pile: [], turnUid: order[0], winnerUids: [] }
                };
            }, undefined, false);
            await room.directoryRef.update({
                status: 'playing',
                playerCount: (room.public?.playerOrder || []).length
            }).catch(() => {});
        } catch (error) {
            console.error('豚の尻尾対戦開始に失敗しました。', error);
            setStatus(error.message || '対戦を開始できませんでした。');
        }
    };

    window.flipPigTailCard = async function (cardIndex = 0) {
        if (!room || requestPending || room.public?.status !== 'playing') return;
        if (!Number.isInteger(cardIndex) || cardIndex < 0
            || cardIndex >= (room.public.game?.ring || []).length) return;
        if (room.isCpuGame) {
            const next = advanceTurn(room.public, room.uid, cardIndex);
            if (!next) return;
            room.public = next;
            render(room.public);
            return;
        }
        requestPending = true;
        render(room.public);
        try {
            await room.publicRef.transaction(
                current => advanceTurn(current, room.uid, cardIndex), undefined, false);
        } catch (error) {
            console.error('豚の尻尾カードめくりに失敗しました。', error);
            setStatus(error.message || 'カードをめくれませんでした。');
        } finally {
            requestPending = false;
            if (room?.public) render(room.public);
        }
    };

    window.leavePigTailRoom = async function () {
        if (!room) return;
        clearTimeout(cpuTimer);
        cpuTimer = null;
        if (room.isCpuGame) {
            room = null;
            document.getElementById('pigtail-game').hidden = true;
            document.getElementById('pigtail-setup').hidden = false;
            return;
        }
        try {
            room.publicRef.off();
            if (room.directoryRef) await room.directoryRef.onDisconnect().cancel();
            if (room.isHost) {
                if (room.directoryRef) await room.directoryRef.remove();
                await room.roomRef.remove();
            } else {
                await room.publicRef.child(`players/${room.uid}`).remove();
                const snapshot = await room.publicRef.once('value');
                const data = snapshot.val();
                if (data) {
                    const order = (data.playerOrder || []).filter(uid => uid !== room.uid);
                    await room.publicRef.update({ playerOrder: order });
                    if (room.directoryRef) await room.directoryRef.child('playerCount').set(order.length);
                }
            }
        } catch (error) {
            console.error('豚の尻尾部屋の退出に失敗しました。', error);
        } finally {
            room = null;
            document.getElementById('pigtail-game').hidden = true;
            document.getElementById('pigtail-setup').hidden = false;
            refreshPigTailRoomDirectory();
        }
    };

    window.returnToPigTailStart = function () {
        window.stopPigTailRoomDirectoryListener();
        if (room) {
            leavePigTailRoom().finally(() => window.returnToStartScreen?.());
        } else {
            window.returnToStartScreen?.();
        }
    };

    window.openPigTailAchievements = function () {
        renderAchievements();
        document.getElementById('pigtail-achievement-dialog').showModal();
    };

    window.renderPigTailAchievements = renderAchievements;
    window.getPigTailAdminAchievements = () => achievements;
    window.isPigTailAchievementUnlocked = id => unlockedAchievements().includes(id);
    window.grantPigTailAdminAchievement = id => awardAchievement(id);
    window.isPigTailAdminModeEnabled = () => adminModeEnabled;
    window.togglePigTailAdminPanel = toggleAdminPanel;
    window.unlockPigTailAdminMode = unlockAdminMode;
    window.setPigTailAdminVictoryCount = setAdminVictoryCount;

    window.addEventListener('resize', () => {
        if (room?.public) render(room.public);
    });
})();
