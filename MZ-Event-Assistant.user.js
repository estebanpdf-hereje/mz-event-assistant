
// ==UserScript==
// @name         MZ Event Assistant
// @namespace    mz.event.assistant
// @version      1.5.3
// @author       Esteban Pavón
// @updateURL    https://raw.githubusercontent.com/estebanpdf-hereje/mz-event-assistant/main/MZ-Event-Assistant.user.js
// @downloadURL  https://raw.githubusercontent.com/estebanpdf-hereje/mz-event-assistant/main/MZ-Event-Assistant.user.js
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

    const RELOAD_WAIT = 5 * 1000;
    const RELOAD_RETRY = 30 * 1000;
    const MAX_RELOAD_ATTEMPTS = 3;
    const CLAIM_CONFIRM_TIMEOUT = 180 * 1000;

    // ALMACENAMIENTO
    const KEY_HISTORY = 'mz_event_history';
    const KEY_PENDING = 'mz_claim_pending';
    const KEY_LAST_RESET = 'mz_event_last_reset';
    const KEY_NAV = 'mz_event_navigation';
    const KEY_ENABLED = 'mz_event_assistant_enabled';
    const KEY_LAST_COUNTER = 'mz_event_last_counter';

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
                MZ Event Assistant 1.5.3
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
                Proceso: Monitoreando evento
            </div>

            <div id="mz-next-nav"
                 style="font-size:11px;margin-top:6px">
                Acción al llegar a cero: recargar y reclamar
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

        panel.querySelector('#mz-time').textContent =
            formatTime(seconds);

        if (status) {
            panel.querySelector('#mz-status').textContent = status;
        }

        const last = history.length ? history[0].date : '--';

        panel.querySelector('#mz-last').textContent =
            `Última reclamación: ${last}`;

        const pending = GM_getValue(KEY_PENDING, null);

        panel.querySelector('#mz-navigation').textContent =
            `Proceso: ${pending
                ? pending.stage === 'clicked'
                    ? 'Verificando reclamo'
                    : 'Preparando reclamación'
                : 'Monitoreando evento'}`;

        panel.querySelector('#mz-next-nav').textContent =
            'Acción al llegar a cero: recargar y reclamar';

        panel.querySelector('#mz-toggle').textContent =
            enabled ? 'Pausar automatización' : 'Reanudar automatización';
    }

    // LA NAVEGACIÓN A HOME SE REEMPLAZÓ POR RECARGA DIRECTA DEL EVENTO.
    function handleNavigation() {
        GM_setValue(KEY_NAV, { phase: 'idle' });
    }

    // RECARGAR EL EVENTO Y RECLAMAR CUANDO EL BOTÓN ESTÉ DISPONIBLE
    function checkClaim(seconds) {
        if (seconds === null) return;

        const now = Date.now();
        let pending = GM_getValue(KEY_PENDING, null);

        // CONFIRMAR EL RECLAMO CUANDO EL CONTADOR VUELVE A INICIAR.
        // LUEGO RECARGAR PARA ACTUALIZAR LOS DATOS VISIBLES.
        if (pending && pending.stage === 'clicked' && seconds > 60) {
            addHistory('Automática');

            GM_setValue(KEY_LAST_RESET, now);

            GM_setValue(KEY_PENDING, {
                stage: 'post_claim_reload',
                timestamp: now,
                attempts: pending.attempts || 1
            });

            updatePanel(
                'Reclamación confirmada. Actualizando el evento en 3 segundos...'
            );

            setTimeout(() => location.reload(), 3000);
            return;
        }

        // AL REGRESAR DE LA RECARGA POSTERIOR AL RECLAMO,
        // LIMPIAR EL ESTADO PENDIENTE.
        if (pending &&
            pending.stage === 'post_claim_reload' &&
            seconds > 60) {

            GM_setValue(KEY_PENDING, null);
            updatePanel('Evento actualizado. Reclamo completado.');
            return;
        }

        // SI EL CONTADOR YA NO ESTÁ EN CERO, NO INICIAR OTRO RECLAMO.
        if (seconds > 0) {
            if (pending && pending.stage !== 'clicked') {
                GM_setValue(KEY_PENDING, null);

                updatePanel(
                    'El contador ya se reinició. Se cancela el intento pendiente.'
                );
            }

            return;
        }

        // PRIMERA RECARGA AL LLEGAR A CERO.
        if (!pending) {
            pending = {
                stage: 'reload_wait',
                timestamp: now,
                attempts: 1
            };

            GM_setValue(KEY_PENDING, pending);
            updatePanel('Contador en cero. Recargando el evento...');

            location.reload();
            return;
        }

        // SI YA SE PULSÓ RECLAMAR, ESPERAR CONFIRMACIÓN.
        if (pending.stage === 'clicked') {
            if (now - pending.timestamp > CLAIM_CONFIRM_TIMEOUT) {
                updatePanel(
                    'No se pudo confirmar el reclamo. Se volverá a comprobar tras recargar.'
                );

                GM_setValue(KEY_PENDING, {
                    stage: 'reload_wait',
                    timestamp: now,
                    attempts: (pending.attempts || 1) + 1
                });

                location.reload();
            }

            return;
        }

        // ESPERAR 5 SEGUNDOS DESPUÉS DE LA RECARGA.
        if (now - pending.timestamp < RELOAD_WAIT) {
            updatePanel(
                'Evento recargado. Esperando 5 segundos para habilitar Reclamar...'
            );

            return;
        }

        // COMPROBAR SI EL BOTÓN ESTÁ HABILITADO.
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

        // SI EL BOTÓN SIGUE BLOQUEADO, LIMITAR LOS INTENTOS.
        if ((pending.attempts || 1) >= MAX_RELOAD_ATTEMPTS) {
            GM_setValue(KEY_PENDING, null);

            updatePanel(
                'El botón sigue deshabilitado tras 3 recargas. Revisar manualmente.'
            );

            return;
        }

        // VOLVER A RECARGAR DESPUÉS DE 30 SEGUNDOS.
        if (now - pending.timestamp >= RELOAD_RETRY) {
            GM_setValue(KEY_PENDING, {
                stage: 'reload_wait',
                timestamp: now,
                attempts: (pending.attempts || 1) + 1
            });

            updatePanel('El botón sigue deshabilitado. Recargando nuevamente...');

            location.reload();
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

            updatePanel('Nuevo ciclo detectado.');
        }

        GM_setValue(KEY_LAST_COUNTER, seconds);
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

        updatePanel();
    }

    // INICIO
    function init() {
        createPanel();

        GM_setValue(KEY_NAV, { phase: 'idle' });

        tick();
        setInterval(tick, 1000);
    }

    init();

})();
