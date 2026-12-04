(() => {
    const suits = [
        { id: 'spade', symbol: '♠', red: false },
        { id: 'heart', symbol: '♥', red: true },
        { id: 'club', symbol: '♣', red: false },
        { id: 'diamond', symbol: '♦', red: true }
    ];
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const state = {
        players: [],
        ring: [],
        pile: [],
        turn: 0,
        finished: false
    };

    function makeDeck() {
        const deck = [];
        suits.forEach(suit => {
            ranks.forEach(rank => deck.push({ suit: suit.id, symbol: suit.symbol, rank, red: suit.red }));
        });
        for (let i = deck.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [deck[i], deck[j]] = [deck[j], deck[i]];
        }
        return deck;
    }

    function renderNameFields() {
        const count = Number(document.getElementById('pigtail-player-count').value);
        const container = document.getElementById('pigtail-name-fields');
        container.replaceChildren();
        for (let i = 0; i < count; i++) {
            const label = document.createElement('label');
            label.textContent = `プレイヤー${i + 1} `;
            const input = document.createElement('input');
            input.id = `pigtail-name-${i}`;
            input.type = 'text';
            input.maxLength = 16;
            input.value = `プレイヤー${i + 1}`;
            label.append(input);
            container.append(label);
        }
    }

    function createCard(card) {
        const element = document.createElement('div');
        element.className = `pigtail-card${card.red ? ' red' : ''}`;
        element.textContent = `${card.rank}${card.symbol}`;
        return element;
    }

    function renderPlayers() {
        const container = document.getElementById('pigtail-players');
        container.replaceChildren();
        state.players.forEach((player, index) => {
            const element = document.createElement('div');
            element.className = `pigtail-player${index === state.turn && !state.finished ? ' active' : ''}`;
            element.innerHTML = `<strong>${escapeHtml(player.name)}</strong><br>${player.captured}枚`;
            container.append(element);
        });
    }

    function escapeHtml(value) {
        const div = document.createElement('div');
        div.textContent = value;
        return div.innerHTML;
    }

    function renderGame() {
        document.getElementById('pigtail-ring-count').textContent =
            state.ring.length ? `${state.ring.length}枚` : 'なし';
        const pile = document.getElementById('pigtail-pile');
        pile.replaceChildren();
        const top = state.pile[state.pile.length - 1];
        if (top) pile.append(createCard(top));
        else {
            const empty = document.createElement('div');
            empty.textContent = '場札なし';
            pile.append(empty);
        }
        renderPlayers();
        document.getElementById('pigtail-turn').disabled = state.finished;
    }

    function finishGame() {
        state.finished = true;
        const minimum = Math.min(...state.players.map(player => player.captured));
        const winners = state.players.filter(player => player.captured === minimum);
        const names = winners.map(player => player.name).join('・');
        document.getElementById('pigtail-status').textContent =
            winners.length === 1
                ? `${names}の勝ち！引き取った枚数: ${minimum}枚`
                : `${names}が同点で勝ち！引き取った枚数: ${minimum}枚`;
        renderGame();
    }

    window.startPigTail = function () {
        if (typeof gameStarted !== 'undefined' && gameStarted) return;
        if (typeof gameStarted !== 'undefined') window.gameStarted = true;
        document.getElementById('start-screen').hidden = true;
        document.getElementById('pigtail-screen').hidden = false;
        document.getElementById('pigtail-setup').hidden = false;
        document.getElementById('pigtail-game').hidden = true;
        document.body.classList.add('pigtail-mode');
        document.body.classList.remove('poker-mode', 'blackjack-mode', 'daifugo-mode');
        ['poker-screen', 'blackjack-screen', 'daifugo-screen'].forEach(id => {
            const element = document.getElementById(id);
            if (element) element.hidden = true;
        });
        window.setGameContentInert?.(false);
        renderNameFields();
    };

    window.returnToPigTailStart = function () {
        document.getElementById('pigtail-game').hidden = true;
        document.getElementById('pigtail-setup').hidden = false;
        if (typeof window.returnToStartScreen === 'function') {
            window.returnToStartScreen();
        } else {
            document.body.classList.remove('pigtail-mode');
            document.getElementById('pigtail-screen').hidden = true;
            document.getElementById('start-screen').hidden = false;
        }
    };

    window.startPigTailGame = function () {
        const count = Number(document.getElementById('pigtail-player-count').value);
        state.players = [];
        for (let i = 0; i < count; i++) {
            const input = document.getElementById(`pigtail-name-${i}`);
            const name = input.value.trim().slice(0, 16) || `プレイヤー${i + 1}`;
            state.players.push({ name, captured: 0 });
        }
        state.ring = makeDeck();
        state.pile = [];
        state.turn = 0;
        state.finished = false;
        document.getElementById('pigtail-setup').hidden = true;
        document.getElementById('pigtail-game').hidden = false;
        document.getElementById('pigtail-status').textContent =
            `${state.players[0].name}の番です。カードをめくってください。`;
        renderGame();
    };

    window.resetPigTailGame = function () {
        document.getElementById('pigtail-setup').hidden = false;
        document.getElementById('pigtail-game').hidden = true;
        state.finished = false;
        state.players = [];
        state.ring = [];
        state.pile = [];
        renderNameFields();
    };

    window.flipPigTailCard = function () {
        if (state.finished || state.ring.length === 0) return;
        const card = state.ring.shift();
        const previous = state.pile[state.pile.length - 1];
        state.pile.push(card);

        if (previous && previous.suit === card.suit) {
            const player = state.players[state.turn];
            player.captured += state.pile.length;
            document.getElementById('pigtail-status').textContent =
                `${player.name}が場札${state.pile.length}枚を引き取りました。`;
            state.pile = [];
        } else {
            document.getElementById('pigtail-status').textContent =
                `${state.players[state.turn].name}が${card.rank}${card.symbol}をめくりました。`;
        }

        if (state.ring.length === 0) {
            finishGame();
            return;
        }

        state.turn = (state.turn + 1) % state.players.length;
        if (!state.pile.length) {
            document.getElementById('pigtail-status').textContent +=
                ` 次は${state.players[state.turn].name}の番です。`;
        } else {
            document.getElementById('pigtail-status').textContent +=
                ` 次は${state.players[state.turn].name}の番です。`;
        }
        renderGame();
    };

    document.getElementById('pigtail-player-count')
        .addEventListener('change', renderNameFields);
    renderNameFields();
})();
