
// ==UserScript==
// @name         MZ Event Assistant
// @namespace    mz.event.assistant
// @version      1.5.2
// @author       Esteban Pavón
// @description  Reclamos automáticos y navegación inteligente MZ 25 Years
// @match        https://www.managerzone.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    // CONFIGURACIÓN
    const TIMER_ID = 'next-reset-clock';
    const CLAIM_ID = 'claim';

    const HOME_SELECTOR = '#top_item_fa-home a';
    const EVENT_SELECTOR = 'a[href="/?p=event"]';

    const NAV_INTERVAL = 30 * 60 * 1000;
    const WAIT_AFTER_CLAIM = 10 * 1000;
    const WAIT_AT_HOME = 15 * 1000;
    const PRECLAIM_SECONDS = 5 * 60;
    const PENDING_TIMEOUT = 180 * 1000;

    // ALMACENAMIENTO
    const KEY_HISTORY = 'mz_event_history';
    const KEY_PENDING = 'mz_claim_pending';
    const KEY_LAST_RESET = 'mz_event_last_reset';
    const KEY_NAV = 'mz_event_navigation';
    const KEY_ENABLED = 'mz_event_assistant_enabled';
    const KEY_LAST_COUNTER = 'mz_event_last_counter';
    const KEY_NEXT_NAV = 'mz_event_next_navigation';
    const KEY_PRECLAIM_DONE = 'mz_event_preclaim_done';

    let panel = null;

    // DETECTAR PÁGINA
    function getPage() {
        const p = new URLSearchParams(location.search).get('p');

        if (p === 'event') return 'event';
        if (p === 'clubhouse' || !p) return 'home';

        return 'other';
    }

    // LEER CONTADOR
    function getRemainingSeconds() {
        const element = document.getElementById(TIMER_ID);
        if (!element) return null;

        const value = element.textContent.trim();
        const match = value.match(
            /(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?/i
        );

        if (!match || !match[0].trim()) return null;

        return Number(match[1] || 0) * 3600 +
            Number(match[2] || 0) * 60 +
            Number(match[3] || 0);
    }

    // FORMATEAR TIEMPO
    function formatTime(seconds) {
        if (seconds === null || seconds < 0) return '--';

        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = seconds % 60;

        return `${h}h ${m}m ${s}s`;
    }

    // COMPROBAR BOTÓN RECLAMAR
    function isClaimEnabled(button) {
        if (!button) return false;

        return !button.disabled &&
            !button.hasAttribute('disabled') &&
            button.getAttribute('aria-disabled') !== 'true' &&
            !button.classList.contains('buttondiv_disabled') &&
            !button.classList.contains('disabled');
    }

    // HISTORIAL
    function addHistory(type) {
        const history = GM_getValue(KEY_HISTORY, []);

        history.unshift({
            timestamp: Date.now(),
            date: new Date().toLocaleString(),
            type: type
        });

        GM_setValue(KEY_HISTORY, history.slice(0, 20));
    }

    // PANEL VISUAL
    function createPanel() {
        panel = document.getElementById('mz-event-assistant');

        if (panel) return;

        panel = document.createElement('div');
        panel.id = 'mz-event-assistant';

        panel.style.cssText = `
            position: fixed !important;
            right: 12px !important;
            bottom: 12px !important;
            z-index: 999999 !important;
            width: 280px !important;
            min-width: 280px !important;
            max-width: 280px !important;
            box-sizing: border-box !important;
            background: rgba(32, 43, 58, 0.97) !important;
            color: white !important;
            padding: 12px !important;
            border-radius: 10px !important;
            box-shadow: 0 5px 15px #0008;
            font-family: Arial, sans-serif;
            font-size: 12px;
        `;

        panel.innerHTML = `
            <div style="font-size:18px;font-weight:bold;margin-bottom:8px">
                MZ Event Assistant 1.5.1
            </div>

            <div style="font-size:13px">Próximo reinicio:</div>

            <div id="mz-time"
                 style="font-size:27px;font-weight:bold;margin:3px 0 8px">
                --
            </div>

            <div id="mz-status" style="font-size:12px;margin-bottom:7px">
                Iniciando...
            </div>

            <div id="mz-last" style="font-size:11px;margin-bottom:6px">
                Última reclamación: --
            </div>

            <div id="mz-navigation" style="font-size:11px">
                Navegación: En espera
            </div>

            <div id="mz-next-nav"
                 style="font-size:11px;margin-top:6px">
                Próxima visita a Home: --
            </div>

            <button id="mz-toggle"
                style="margin-top:9px;padding:5px 8px;font-size:11px;cursor:pointer">
                Pausar automatización
            </button>

            <div style="
                margin-top:10px;
                padding-top:7px;
                border-top:1px solid #526071;
                text-align:right;
                color:#aebdce;
                font-size:10px;
                font-style:italic;
            ">
                Desarrollado por Esteban Pavón
            </div>
        `;

        document.body.appendChild(panel);

        panel.querySelector('#mz-toggle').addEventListener('click', () => {
            const enabled = GM_getValue(KEY_ENABLED, true);
            GM_setValue(KEY_ENABLED, !enabled);
            updatePanel();
        });
    }

    // ACTUALIZAR PANEL
    function updatePanel(status) {
        if (!panel) return;

        const seconds = getRemainingSeconds();
        const history = GM_getValue(KEY_HISTORY, []);
        const enabled = GM_getValue(KEY_ENABLED, true);
        const navigation = GM_getValue(KEY_NAV, { phase: 'idle' });

        panel.querySelector('#mz-time').textContent =
            formatTime(seconds);

        if (status) {
            panel.querySelector('#mz-status').textContent = status;
        }

        const last = history.length ? history[0].date : '--';

        panel.querySelector('#mz-last').textContent =
            `Última reclamación: ${last}`;

        const navLabels = {
            idle: 'En espera',
            to_home: 'Preparando Home',
            on_home: 'En Home',
            to_event: 'Esperando regreso',
            back_event: 'Volviendo al evento'
        };

        panel.querySelector('#mz-navigation').textContent =
            `Navegación: ${navLabels[navigation.phase] || navigation.phase}`;

        // CUENTA REGRESIVA PARA PRÓXIMA VISITA
        const nextNav = GM_getValue(KEY_NEXT_NAV, null);

        let nextNavText = '--';

        if (nextNav !== null) {
            const remaining = Math.max(
                0,
                Math.ceil((nextNav - Date.now()) / 1000)
            );

            nextNavText = formatTime(remaining);
        }

        panel.querySelector('#mz-next-nav').textContent =
            `Próxima visita a Home: ${nextNavText}`;

        panel.querySelector('#mz-toggle').textContent =
            enabled ? 'Pausar automatización' : 'Reanudar automatización';
    }

    // INICIAR NAVEGACIÓN
    function startNavigation(reason, delay) {
        const current = GM_getValue(KEY_NAV, { phase: 'idle' });

        if (current.phase !== 'idle') return false;

        GM_setValue(KEY_NAV, {
            phase: 'to_home',
            reason: reason,
            actionAt: Date.now() + delay
        });

        updatePanel(reason);
        return true;
    }

    // GESTIONAR NAVEGACIÓN
    function handleNavigation() {
        if (!GM_getValue(KEY_ENABLED, true)) return;

        const page = getPage();
        const nav = GM_getValue(KEY_NAV, { phase: 'idle' });
        const now = Date.now();

        // EVENTO -> HOME
        if (page === 'event' && nav.phase === 'to_home') {
            if (now < nav.actionAt) return;

            const link = document.querySelector(HOME_SELECTOR);

            if (!link) {
                updatePanel('No se encontró el botón Home');
                return;
            }

            GM_setValue(KEY_NAV, {
                phase: 'on_home',
                reason: nav.reason,
                actionAt: now
            });

            updatePanel('Navegando a Home...');
            link.click();
            return;
        }

        // HOME CARGADO
        if (page === 'home' && nav.phase === 'on_home') {
            GM_setValue(KEY_NAV, {
                phase: 'to_event',
                reason: nav.reason,
                actionAt: now + WAIT_AT_HOME
            });

            updatePanel('En Home. Esperando 15 segundos...');
            return;
        }

        // HOME -> EVENTO
        if (page === 'home' && nav.phase === 'to_event') {
            if (now < nav.actionAt) return;

            const link = document.querySelector(EVENT_SELECTOR);

            if (!link) {
                updatePanel('No se encontró el acceso al evento');
                return;
            }

            GM_setValue(KEY_NAV, {
                phase: 'back_event',
                reason: nav.reason,
                actionAt: now
            });

            updatePanel('Volviendo al evento...');
            link.click();
            return;
        }

        // EVENTO CARGADO NUEVAMENTE
        if (page === 'event' && nav.phase === 'back_event') {
            GM_setValue(KEY_NAV, { phase: 'idle' });
            GM_setValue(KEY_NEXT_NAV, now + NAV_INTERVAL);

            updatePanel('Navegación completada. Monitoreando evento.');
        }
    }

    // COMPROBAR RECLAMACIÓN
    function checkClaim(seconds) {
        if (seconds === null) return;

        let pending = GM_getValue(KEY_PENDING, null);
        const now = Date.now();

        // CONFIRMAR REINICIO DEL CONTADOR
        if (pending && seconds > 60) {
            addHistory('Automática');

            GM_setValue(KEY_PENDING, null);
            GM_setValue(KEY_LAST_RESET, now);
            GM_setValue(KEY_PRECLAIM_DONE, false);

            startNavigation(
                'Reclamación confirmada. Preparando Home...',
                WAIT_AFTER_CLAIM
            );

            updatePanel('Reclamación confirmada.');
            return;
        }

        // EXPIRAR INTENTO SIN CONFIRMACIÓN
        if (pending && now - pending.timestamp > PENDING_TIMEOUT) {
            GM_setValue(KEY_PENDING, null);
            pending = null;

            updatePanel('No se confirmó el reclamo. Verificando nuevamente...');
        }

        if (pending) return;

        // RECLAMAR SOLAMENTE CUANDO LLEGÓ A CERO
        if (seconds <= 0) {
            const button = document.getElementById(CLAIM_ID);

            if (!isClaimEnabled(button)) {
                updatePanel('Esperando habilitación del botón Reclamar...');
                return;
            }

            GM_setValue(KEY_PENDING, {
                timestamp: now
            });

            updatePanel('Ejecutando reclamación automática...');
            button.click();
        }
    }

    // DETECTAR REINICIOS EXTERNOS
    function checkExternalReset(seconds) {
        if (seconds === null) return;

        const previous = GM_getValue(KEY_LAST_COUNTER, null);
        const pending = GM_getValue(KEY_PENDING, null);

        if (previous !== null && seconds > previous + 120 && !pending) {
            addHistory('Reinicio detectado');

            GM_setValue(KEY_LAST_RESET, Date.now());
            GM_setValue(KEY_PRECLAIM_DONE, false);

            startNavigation('Nuevo ciclo detectado. Preparando Home...', 0);
            updatePanel('Nuevo ciclo detectado.');
        }

        GM_setValue(KEY_LAST_COUNTER, seconds);
    }

    // NAVEGACIÓN PREVENTIVA A 5 MINUTOS
    function checkPreclaimNavigation(seconds) {
        if (seconds === null) return;

        if (
            seconds <= PRECLAIM_SECONDS &&
            seconds > 30 &&
            !GM_getValue(KEY_PRECLAIM_DONE, false)
        ) {
            const nav = GM_getValue(KEY_NAV, { phase: 'idle' });

            if (nav.phase === 'idle') {
                const started = startNavigation(
                    'Preparando próximo reclamo...',
                    0
                );

                if (started) {
                    GM_setValue(KEY_PRECLAIM_DONE, true);
                    updatePanel('Navegación preventiva antes del reclamo.');
                }
            }
        }
    }

    // MONITOREO PRINCIPAL
    function tick() {
        if (!GM_getValue(KEY_ENABLED, true)) {
            updatePanel('Automatización pausada.');
            return;
        }

        handleNavigation();

        if (getPage() !== 'event') return;

        const seconds = getRemainingSeconds();

        if (seconds === null) {
            updatePanel('Esperando contador del evento...');
            return;
        }

        checkExternalReset(seconds);
        checkClaim(seconds);
        checkPreclaimNavigation(seconds);

        // NAVEGACIÓN PERIÓDICA CADA 30 MINUTOS
        let nextNav = GM_getValue(KEY_NEXT_NAV, null);

        if (nextNav === null) {
            nextNav = Date.now() + NAV_INTERVAL;
            GM_setValue(KEY_NEXT_NAV, nextNav);
        }

        const nav = GM_getValue(KEY_NAV, { phase: 'idle' });

        if (
            nav.phase === 'idle' &&
            Date.now() >= nextNav &&
            seconds > 600
        ) {
            startNavigation('Mantenimiento cada 30 minutos...', 0);
        }

        updatePanel();
    }

    // INICIO
    function init() {
        createPanel();

        if (
            GM_getValue(KEY_NEXT_NAV, null) === null &&
            getPage() === 'event'
        ) {
            GM_setValue(KEY_NEXT_NAV, Date.now() + NAV_INTERVAL);
        }

        tick();
        setInterval(tick, 1000);
    }

    init();

})();
