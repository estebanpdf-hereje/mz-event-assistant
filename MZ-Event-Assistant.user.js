
// ==UserScript==
// @name         MZ Event Assistant
// @namespace    mz.event.assistant
// @version      1.5.7
// @author       Esteban Pavón
// @updateURL    https://raw.githubusercontent.com/estebanpdf-hereje/mz-event-assistant/main/MZ-Event-Assistant.user.js
// @downloadURL  https://raw.githubusercontent.com/estebanpdf-hereje/mz-event-assistant/main/MZ-Event-Assistant.user.js
// @description  Reclamos automáticos con temporizadores variables MZ 25 Years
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

    // INTERVALOS VARIABLES
    const NAV_INTERVAL_MIN = 15 * 60 * 1000; // 15 minutos
    const NAV_INTERVAL_MAX = 30 * 60 * 1000; // 30 minutos
    const WAIT_AT_HOME = 15 * 1000; // permanencia fija en Home
    const CLAIM_DELAY_MIN = 2 * 60 * 1000; // 2 minutos
    const CLAIM_DELAY_MAX = 8 * 60 * 1000; // 8 minutos
    const PRECLAIM_SECONDS = 5 * 60;

    const RELOAD_WAIT = 5 * 1000;
    const RELOAD_RETRY = 30 * 1000;
    const MAX_RELOAD_ATTEMPTS = 3;
    const CLAIM_CONFIRM_TIMEOUT = 180 * 1000;
    const WAIT_AFTER_CLAIM = 3 * 1000;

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

    // GENERAR UN ENTERO ALEATORIO ENTRE MÍNIMO Y MÁXIMO (INCLUSIVE)
    function randomBetween(min, max) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }

    // PROGRAMAR LA PRÓXIMA VISITA A HOME Y GUARDARLA
    function scheduleNextNavigation(from = Date.now()) {
        const interval = randomBetween(NAV_INTERVAL_MIN, NAV_INTERVAL_MAX);
        const next = from + interval;
        GM_setValue(KEY_NEXT_NAV, next);
        return next;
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
                MZ Event Assistant 1.5.7
            </div>

            <div style="font-size:13px">Próximo reinicio:</div>

            <div id="mz-time"
                 style="font-size:27px;font-weight:bold;margin:3px 0 8px">
                --
            </div>

            <div id="mz-status" style="font-size:12px;margin-bottom:7px">
                Iniciando...
            </div>

            <div id="mz-claim-wait" style="font-size:11px;margin-bottom:6px">
                Espera para reclamar: --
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

            <div id="mz-shortcuts" style="display:flex;gap:5px;margin-top:10px">
                <a href="/" style="flex:1;text-align:center;padding:7px 4px;background:#526b85;color:white;text-decoration:none;border-radius:4px;font-size:11px">Home</a>
                <a href="/?p=team" style="flex:1;text-align:center;padding:7px 4px;background:#526b85;color:white;text-decoration:none;border-radius:4px;font-size:11px">Club</a>
                <a href="/?p=match&sub=scheduled" style="flex:1;text-align:center;padding:7px 4px;background:#526b85;color:white;text-decoration:none;border-radius:4px;font-size:11px">Partidos</a>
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

        const pending = GM_getValue(KEY_PENDING, null);
        let claimWaitText = 'No programada';
        if (pending && pending.stage === 'random_wait' && pending.actionAt) {
            const remaining = Math.max(0, Math.ceil((pending.actionAt - Date.now()) / 1000));
            claimWaitText = formatTime(remaining);
        } else if (pending && pending.stage === 'reload_wait') {
            claimWaitText = 'Preparando reclamo';
        } else if (pending && pending.stage === 'clicked') {
            claimWaitText = 'Verificando reclamo';
        }
        panel.querySelector('#mz-claim-wait').textContent =
            `Espera para reclamar: ${claimWaitText}`;

        const navLabels = {
            idle: 'En espera',
            to_home: 'Preparando Home',
            on_home: 'En Home',
            to_event: 'Esperando regreso',
            back_event: 'Volviendo al evento'
        };

        panel.querySelector('#mz-navigation').textContent =
            `Navegación: ${navLabels[navigation.phase] || navigation.phase}`;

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
        let nav = GM_getValue(KEY_NAV, { phase: 'idle' });
        const now = Date.now();

        // RECUPERACIÓN: si estamos en EVENTO pero quedó guardada la fase
        // to_event, la navegación anterior quedó desincronizada (por ejemplo,
        // se volvió manualmente al evento o el enlace no cambió de página).
        // Se libera el estado y se programa una nueva visita aleatoria.
        if (page === 'event' && nav.phase === 'to_event') {
            GM_setValue(KEY_NAV, { phase: 'idle' });
            scheduleNextNavigation(now);
            updatePanel('Navegación recuperada. Próxima visita programada.');
            nav = { phase: 'idle' };
        }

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
            scheduleNextNavigation(now);

            updatePanel('Navegación completada. Monitoreando evento.');
        }
    }

    // GESTIÓN DE RECLAMACIONES
    function checkClaim(seconds) {
        if (seconds === null) return;

        const now = Date.now();
        let pending = GM_getValue(KEY_PENDING, null);

        // CONFIRMAR RECLAMACIÓN
        if (pending && pending.stage === 'clicked' && seconds > 60) {
            addHistory('Automática');

            GM_setValue(KEY_LAST_RESET, now);
            GM_setValue(KEY_PRECLAIM_DONE, false);

            GM_setValue(KEY_PENDING, {
                stage: 'post_claim_reload',
                actionAt: now + WAIT_AFTER_CLAIM
            });

            updatePanel('Reclamación confirmada. Actualizando el evento...');
            return;
        }

        // EJECUTAR RECARGA POSTERIOR AL RECLAMO
        if (pending && pending.stage === 'post_claim_reload') {
            if (now >= pending.actionAt) {
                GM_setValue(KEY_PENDING, {
                    stage: 'post_claim_reload_in_progress'
                });

                updatePanel('Actualizando página después del reclamo...');
                location.reload();
            }

            return;
        }

        // REGRESO DE LA RECARGA POSTERIOR
        if (pending && pending.stage === 'post_claim_reload_in_progress') {
            GM_setValue(KEY_PENDING, null);
            updatePanel('Reclamo completado. Evento actualizado.');
            return;
        }

        // SI EL CONTADOR SE REINICIÓ SIN RECLAMO PENDIENTE
        if (seconds > 0) {
            if (pending && pending.stage !== 'clicked') {
                GM_setValue(KEY_PENDING, null);
                updatePanel('El contador se reinició. Intento pendiente cancelado.');
            }

            return;
        }

        // PROGRAMAR UNA ESPERA ALEATORIA AL LLEGAR A CERO
        if (!pending) {
            const delay = randomBetween(CLAIM_DELAY_MIN, CLAIM_DELAY_MAX);
            GM_setValue(KEY_PENDING, {
                stage: 'random_wait',
                timestamp: now,
                actionAt: now + delay,
                delay: delay,
                attempts: 1
            });

            updatePanel(`Contador en cero. Reclamo programado dentro de ${Math.ceil(delay / 60000)} minutos.`);
            return;
        }

        // AL TERMINAR LA ESPERA, RECARGAR PARA VERIFICAR EL BOTÓN
        if (pending.stage === 'random_wait') {
            if (now < pending.actionAt) {
                const remaining = Math.max(0, Math.ceil((pending.actionAt - now) / 1000));
                updatePanel(`Esperando antes de reclamar: ${formatTime(remaining)}`);
                return;
            }

            GM_setValue(KEY_PENDING, {
                stage: 'reload_wait',
                timestamp: now,
                attempts: pending.attempts || 1
            });

            updatePanel('Espera finalizada. Recargando para verificar el botón...');
            location.reload();
            return;
        }

        // ESPERAR CONFIRMACIÓN DEL CLIC
        if (pending.stage === 'clicked') {
            if (now - pending.timestamp > CLAIM_CONFIRM_TIMEOUT) {
                updatePanel('No se confirmó el reclamo. Reintentando comprobación...');

                GM_setValue(KEY_PENDING, {
                    stage: 'reload_wait',
                    timestamp: now,
                    attempts: (pending.attempts || 1) + 1
                });

                location.reload();
            }

            return;
        }

        // ESPERAR 5 SEGUNDOS DESPUÉS DE RECARGAR
        if (pending.stage === 'reload_wait') {
            if (now - pending.timestamp < RELOAD_WAIT) {
                updatePanel('Evento recargado. Esperando habilitación de Reclamar...');
                return;
            }

            const button = document.getElementById(CLAIM_ID);

            if (isClaimEnabled(button)) {
                GM_setValue(KEY_PENDING, {
                    stage: 'clicked',
                    timestamp: now,
                    attempts: pending.attempts || 1
                });

                updatePanel('Botón habilitado. Ejecutando reclamación...');
                button.click();
                return;
            }

            if ((pending.attempts || 1) >= MAX_RELOAD_ATTEMPTS) {
                GM_setValue(KEY_PENDING, null);

                updatePanel('Botón deshabilitado tras 3 intentos. Revisar manualmente.');
                return;
            }

            if (now - pending.timestamp >= RELOAD_RETRY) {
                GM_setValue(KEY_PENDING, {
                    stage: 'reload_wait',
                    timestamp: now,
                    attempts: (pending.attempts || 1) + 1
                });

                updatePanel('Botón deshabilitado. Recargando nuevamente...');
                location.reload();
            }
        }
    }

    // DETECTAR REINICIOS EXTERNOS
    function checkExternalReset(seconds) {
        if (seconds === null) return;

        const previous = GM_getValue(KEY_LAST_COUNTER, null);
        const pending = GM_getValue(KEY_PENDING, null);

        if (previous !== null &&
            seconds > previous + 120 &&
            !pending) {

            addHistory('Reinicio detectado');

            GM_setValue(KEY_LAST_RESET, Date.now());
            GM_setValue(KEY_PRECLAIM_DONE, false);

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

        // PROGRAMAR PRIMERA VISITA PERIÓDICA CON INTERVALO ALEATORIO
        let nextNav = GM_getValue(KEY_NEXT_NAV, null);

        if (nextNav === null) {
            nextNav = scheduleNextNavigation();
        }

        // VISITA A HOME CADA 15 A 30 MINUTOS.
        // EVITARLA SI FALTAN 10 MINUTOS O MENOS PARA EL REINICIO.
        const nav = GM_getValue(KEY_NAV, { phase: 'idle' });

        if (
            nav.phase === 'idle' &&
            Date.now() >= nextNav &&
            seconds > 600
        ) {
            startNavigation('Mantenimiento periódico (15 a 30 minutos)...', 0);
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
            scheduleNextNavigation();
        }

        tick();
        setInterval(tick, 1000);
    }

    init();

})();
