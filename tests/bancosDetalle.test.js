import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { DetalleBancoModule } from '../js/modules/bancos/detalle.js';
import {
    extraerNotaTransferencia,
    resolverParejaTransferencia,
    evaluarConciliacionTransferencia
} from '../js/shared/transferenciaUtils.js';

describe('Módulo Detalle Bancario y Libro Auxiliar 360° - TDD Test Suite', () => {

    const cuentaDaviplataMock = {
        id: 23,
        nombre: 'DaviPlata',
        tipo: 'Banco',
        numero: '3158512091',
        estado: 'activo',
        saldo_inicial: 50000
    };

    const cuentaBancolombiaMock = {
        id: 1,
        nombre: '3349 - Bancolombia Wilber',
        tipo: 'Banco',
        numero: '3349',
        estado: 'activo',
        saldo_inicial: 0
    };

    const transaccionesMock = [
        {
            id: 26400,
            fecha: '2026-11-23',
            tipo: 'egreso',
            monto: 19000,
            terceroNombre: 'Diego2025',
            terceroNit: '79981638',
            cuentaContable: 'Otros',
            observaciones: 'Pago varios',
            conciliacion_id: null,
            conciliado_en: null
        },
        {
            id: 26379,
            fecha: '2026-11-20',
            tipo: 'egreso',
            monto: 7952,
            terceroNombre: 'Ajuste automático de conciliación',
            terceroNit: '',
            cuentaContable: 'Impuestos bancarios',
            observaciones: '4x1000 GMF',
            conciliacion_id: 15,
            conciliado_en: '2026-11-20T10:00:00Z'
        },
        {
            id: 26377,
            fecha: '2026-11-20',
            tipo: 'ingreso',
            monto: 1164000,
            terceroNombre: 'Paula Valentina Garcia',
            terceroNit: '1007249489',
            cuentaContable: 'Ingresos No Operacionales',
            observaciones: 'Pago recibido',
            conciliacion_id: null,
            conciliado_en: null
        },
        {
            id: 26368,
            fecha: '2026-11-20',
            tipo: 'ingreso',
            monto: 124000,
            terceroNombre: 'Pedro German Torres V.',
            terceroNit: '80187119',
            cuentaContable: 'Cuentas por Cobrar (Recaudo)',
            observaciones: 'Abono cliente',
            conciliacion_id: 15,
            conciliado_en: '2026-11-20T10:00:00Z'
        },
        {
            id: 26345,
            fecha: '2026-11-16',
            tipo: 'egreso',
            monto: 150000,
            terceroNombre: 'AAACaja general - Retiro Melgar',
            terceroNit: '',
            cuentaContable: 'Transferencia',
            observaciones: 'Traslado a caja',
            conciliacion_id: null,
            conciliado_en: null
        }
    ];

    // =========================================================================
    // 1. DetalleBancoModule.calcularKpis
    // =========================================================================
    describe('DetalleBancoModule.calcularKpis', () => {
        it('debe calcular con exactitud saldo, total entradas, total salidas y métricas de conciliación', () => {
            const saldosMock = { 23: 123383 };
            const kpis = DetalleBancoModule.calcularKpis(cuentaDaviplataMock, saldosMock, transaccionesMock, 3);

            // Saldo en libros = 123,383
            assert.strictEqual(kpis.saldoLibros, 123383);

            // Entradas: 1,164,000 + 124,000 = 1,288,000
            assert.strictEqual(kpis.totalIngresos, 1288000);
            assert.strictEqual(kpis.conteoIngresos, 2);

            // Salidas: 19,000 + 7,952 + 150,000 = 176,952
            assert.strictEqual(kpis.totalEgresos, 176952);
            assert.strictEqual(kpis.conteoEgresos, 3);

            // Movimientos pendientes por conciliar: 3
            assert.strictEqual(kpis.conteoPendientes, 3);

            // Movimientos ya conciliados: 2 (id 26379 y 26368)
            assert.strictEqual(kpis.conteoConciliados, 2);

            // Conteos para pestañas
            assert.strictEqual(kpis.tabCounts.todas, 5);
            assert.strictEqual(kpis.tabCounts.ingresos, 2);
            assert.strictEqual(kpis.tabCounts.egresos, 3);
            assert.strictEqual(kpis.tabCounts.pendientes, 3);
            assert.strictEqual(kpis.tabCounts.conciliados, 2);
        });

        it('debe tolerar datos vacíos o nulos sin producir NaN', () => {
            const kpis = DetalleBancoModule.calcularKpis(null, {}, [], 0);
            assert.strictEqual(kpis.saldoLibros, 0);
            assert.strictEqual(kpis.totalIngresos, 0);
            assert.strictEqual(kpis.totalEgresos, 0);
            assert.strictEqual(kpis.conteoPendientes, 0);
            assert.strictEqual(kpis.conteoConciliados, 0);
            assert.strictEqual(kpis.tabCounts.todas, 0);
        });
    });

    // =========================================================================
    // 2. DetalleBancoModule.filtrarMovimientos
    // =========================================================================
    describe('DetalleBancoModule.filtrarMovimientos', () => {
        it('debe filtrar exclusivamente ingresos al seleccionar pestaña ingresos', () => {
            const filtrados = DetalleBancoModule.filtrarMovimientos(transaccionesMock, { tab: 'ingresos' });
            assert.strictEqual(filtrados.length, 2);
            assert.ok(filtrados.every(t => t.tipo === 'ingreso'));
        });

        it('debe filtrar exclusivamente egresos al seleccionar pestaña egresos', () => {
            const filtrados = DetalleBancoModule.filtrarMovimientos(transaccionesMock, { tab: 'egresos' });
            assert.strictEqual(filtrados.length, 3);
            assert.ok(filtrados.every(t => t.tipo === 'egreso'));
        });

        it('debe filtrar movimientos pendientes de conciliación', () => {
            const filtrados = DetalleBancoModule.filtrarMovimientos(transaccionesMock, { tab: 'pendientes' });
            assert.strictEqual(filtrados.length, 3);
            assert.ok(filtrados.every(t => !t.conciliacion_id && !t.conciliado_en));
        });

        it('debe filtrar movimientos ya conciliados', () => {
            const filtrados = DetalleBancoModule.filtrarMovimientos(transaccionesMock, { tab: 'conciliados' });
            assert.strictEqual(filtrados.length, 2);
            assert.ok(filtrados.every(t => Boolean(t.conciliacion_id || t.conciliado_en)));
        });

        it('debe buscar en tiempo real por tercero insensible a mayúsculas y acentos', () => {
            const filtrados = DetalleBancoModule.filtrarMovimientos(transaccionesMock, { search: 'paula' });
            assert.strictEqual(filtrados.length, 1);
            assert.strictEqual(filtrados[0].id, 26377);
        });

        it('debe buscar por NIT o documento', () => {
            const filtrados = DetalleBancoModule.filtrarMovimientos(transaccionesMock, { search: '80187119' });
            assert.strictEqual(filtrados.length, 1);
            assert.strictEqual(filtrados[0].id, 26368);
        });

        it('debe buscar por categoría contable', () => {
            const filtrados = DetalleBancoModule.filtrarMovimientos(transaccionesMock, { search: 'impuestos' });
            assert.strictEqual(filtrados.length, 1);
            assert.strictEqual(filtrados[0].id, 26379);
        });

        it('debe filtrar por rango de fechas', () => {
            const filtrados = DetalleBancoModule.filtrarMovimientos(transaccionesMock, {
                fechaDesde: '2026-11-20',
                fechaHasta: '2026-11-23'
            });
            // 2026-11-23 (1), 2026-11-20 (3) -> total 4 (excluye 2026-11-16)
            assert.strictEqual(filtrados.length, 4);
        });
    });

    // =========================================================================
    // 3. DetalleBancoModule.getThirdPartyAvatar
    // =========================================================================
    describe('DetalleBancoModule.getThirdPartyAvatar', () => {
        it('debe generar avatar de dos letras para nombres compuestos de clientes/proveedores', () => {
            const avatar = DetalleBancoModule.getThirdPartyAvatar('Paula Valentina Garcia', true);
            assert.strictEqual(avatar.initials, 'PV');
            assert.ok(avatar.bg);
            assert.ok(avatar.color);
        });

        it('debe tolerar nombres de una sola palabra', () => {
            const avatar = DetalleBancoModule.getThirdPartyAvatar('Diego2025', false);
            assert.strictEqual(avatar.initials, 'DI');
        });

        it('debe proveer fallback seguro para registros sin tercero', () => {
            const avatar = DetalleBancoModule.getThirdPartyAvatar('', false);
            assert.strictEqual(avatar.initials, '?');
        });
    });

    // =========================================================================
    // 4. DetalleBancoModule.mapearParaExport & Blindaje CWE-1236
    // =========================================================================
    describe('DetalleBancoModule.mapearParaExport & Blindaje CWE-1236', () => {
        it('debe generar filas tabulares estructuradas para Excel', () => {
            const filas = DetalleBancoModule.mapearParaExport(transaccionesMock, cuentaDaviplataMock);
            assert.strictEqual(filas.length, 5);
            assert.ok(filas[0].Fecha);
            assert.ok(filas[0]['Nº Transacción']);
            assert.ok(filas[0].Tercero);
            assert.ok(filas[0]['Estado Conciliación']);
        });

        it('debe neutralizar inyección de fórmulas (=, +, -, @) en campos de texto', () => {
            const txInyeccion = [{
                id: 99999,
                fecha: '2026-11-24',
                tipo: 'egreso',
                monto: 100,
                terceroNombre: '=cmd|"/c calc"!A0',
                terceroNit: '+573158512091',
                cuentaContable: '@SUM(A1:A10)',
                observaciones: '-2+5+cmd',
                conciliacion_id: null
            }];

            const filas = DetalleBancoModule.mapearParaExport(txInyeccion, cuentaDaviplataMock);
            assert.ok(filas[0].Tercero.startsWith("'="), 'Debe prefijar con apóstrofe');
            assert.ok(filas[0].NIT.startsWith("'+"), 'Debe prefijar con apóstrofe');
            assert.ok(filas[0]['Cuenta Contable'].startsWith("'@"), 'Debe prefijar con apóstrofe');
        });
    });

    // =========================================================================
    // 5. DetalleBancoModule.renderLayout
    // =========================================================================
    describe('DetalleBancoModule.renderLayout', () => {
        it('debe incluir Top Bar con identidad DaviPlata (avatar DP rojo) y botón directo de Conciliar', () => {
            const stateMock = {
                cuenta: cuentaDaviplataMock,
                kpis: {
                    saldoLibros: 123383,
                    totalIngresos: 1288000,
                    conteoIngresos: 2,
                    totalEgresos: 176952,
                    conteoEgresos: 3,
                    conteoPendientes: 3,
                    conteoConciliados: 2,
                    tabCounts: { todas: 5, ingresos: 2, egresos: 3, pendientes: 3, conciliados: 2 }
                },
                currentTab: 'todas',
                searchQuery: '',
                fechaDesde: '',
                fechaHasta: ''
            };

            const html = DetalleBancoModule.renderLayout(stateMock);

            assert.ok(html.includes('dash-layout'), 'Debe usar contenedor dash-layout');
            assert.ok(html.includes('DaviPlata'), 'Debe mostrar el nombre de la cuenta');
            assert.ok(html.includes('DP'), 'Debe mostrar las iniciales del avatar del banco');
            assert.ok(html.includes('payment-kpi-card'), 'Debe usar payment-kpi-card');
            assert.ok(html.includes('payment-tabs-bar'), 'Debe incluir payment-tabs-bar');
            assert.ok(html.includes('dash-table-container'), 'Debe incluir dash-table-container');
            assert.ok(html.includes('#/bancos/conciliacion?banco_id=23'), 'Debe enlazar directamente a conciliar DaviPlata');
            assert.ok(html.includes('btn-export-excel'), 'Debe contener botón de exportar excel');
        });
    });

    // =========================================================================
    // 6. Regresión: Menú de acciones (Ver Detalle / Editar / Eliminar) y Transferencias
    // =========================================================================
    describe('Menú de acciones en tabla y lógica de transferencias', () => {
        it('renderTableContent NO debe bloquear propagación en la celda de acciones y debe incluir data-categoria', () => {
            const tbodyMock = { innerHTML: '' };
            const footerMock = { innerHTML: '' };
            const prevElement = DetalleBancoModule.element;
            const prevTx = DetalleBancoModule.state.transacciones;
            const prevTab = DetalleBancoModule.state.currentTab;
            const prevSearch = DetalleBancoModule.state.searchQuery;
            const prevDesde = DetalleBancoModule.state.fechaDesde;
            const prevHasta = DetalleBancoModule.state.fechaHasta;

            try {
                DetalleBancoModule.element = {
                    querySelector(sel) {
                        if (sel === '#detail-grid-body') return tbodyMock;
                        if (sel === '#detail-grid-footer') return footerMock;
                        return null;
                    }
                };
                DetalleBancoModule.state.currentTab = 'todas';
                DetalleBancoModule.state.searchQuery = '';
                DetalleBancoModule.state.fechaDesde = '';
                DetalleBancoModule.state.fechaHasta = '';
                DetalleBancoModule.state.transacciones = [{
                    id: 26484,
                    fecha: '2026-12-10',
                    tipo: 'ingreso',
                    monto: 20000,
                    categoria: 'Transferencia',
                    grupo_pago_id: '78c272aa-b556-4883-95cb-6465dcabb288',
                    terceroNombre: 'Transferencia desde AAACaja general',
                    terceroNit: '',
                    cuentaContable: 'Transferencia',
                    observaciones: 'Transferencia desde AAACaja general',
                    conciliacion_id: null,
                    conciliado_en: null
                }];

                DetalleBancoModule.renderTableContent();

                assert.ok(!tbodyMock.innerHTML.includes('onclick="event.stopPropagation()"'), 'El <td> de acciones no debe tener stopPropagation en línea');
                assert.ok(tbodyMock.innerHTML.includes('btn-ver-transaccion'), 'Debe renderizar botón Ver Detalle');
                assert.ok(tbodyMock.innerHTML.includes('btn-editar-transaccion'), 'Debe renderizar botón Editar');
                assert.ok(tbodyMock.innerHTML.includes('btn-eliminar-banco'), 'Debe renderizar botón Eliminar');
                assert.ok(tbodyMock.innerHTML.includes('data-categoria="Transferencia"'), 'Debe propagar data-categoria para transferencias');
            } finally {
                DetalleBancoModule.element = prevElement;
                DetalleBancoModule.state.transacciones = prevTx;
                DetalleBancoModule.state.currentTab = prevTab;
                DetalleBancoModule.state.searchQuery = prevSearch;
                DetalleBancoModule.state.fechaDesde = prevDesde;
                DetalleBancoModule.state.fechaHasta = prevHasta;
            }
        });

        it('confirmarEliminar debe invocar anular_transferencia_pareja incluso cuando la transferencia tiene grupo_pago_id', async () => {
            const rpcCalls = [];
            let cacheInvalidated = null;
            let reloaded = false;
            let rendered = false;

            const prevConfirm = globalThis.confirm;
            const prevGetSupabase = DetalleBancoModule.getSupabase;
            const prevGetDB = DetalleBancoModule.getDB;
            const prevLoadInitial = DetalleBancoModule.loadInitialData;
            const prevRender = DetalleBancoModule.render;

            try {
                globalThis.confirm = () => true;
                DetalleBancoModule.getSupabase = async () => ({
                    rpc: async (name, params) => {
                        rpcCalls.push({ name, params });
                        return { error: null };
                    }
                });
                DetalleBancoModule.getDB = async () => ({
                    invalidateCache: (store) => { cacheInvalidated = store; }
                });
                DetalleBancoModule.loadInitialData = async () => { reloaded = true; };
                DetalleBancoModule.render = () => { rendered = true; };

                await DetalleBancoModule.confirmarEliminar({
                    id: '26484',
                    grupo: '78c272aa-b556-4883-95cb-6465dcabb288',
                    categoria: 'Transferencia',
                    monto: '20000',
                    fecha: '2026-12-10'
                });

                assert.strictEqual(rpcCalls.length, 1);
                assert.strictEqual(rpcCalls[0].name, 'anular_transferencia_pareja');
                assert.deepStrictEqual(rpcCalls[0].params, { p_id: 26484 });
                assert.strictEqual(cacheInvalidated, 'transacciones');
                assert.strictEqual(reloaded, true);
                assert.strictEqual(rendered, true);
            } finally {
                globalThis.confirm = prevConfirm;
                DetalleBancoModule.getSupabase = prevGetSupabase;
                DetalleBancoModule.getDB = prevGetDB;
                DetalleBancoModule.loadInitialData = prevLoadInitial;
                DetalleBancoModule.render = prevRender;
            }
        });

        it('extraerNotaTransferencia debe separar correctamente la nota después del guion largo', () => {
            assert.strictEqual(extraerNotaTransferencia('Transferencia desde AAACaja general'), '');
            assert.strictEqual(extraerNotaTransferencia('Transferencia a Nequi'), '');
            assert.strictEqual(
                extraerNotaTransferencia('Transferencia desde AAACaja general — Transferencia en efectivo Corresponsal'),
                'Transferencia en efectivo Corresponsal'
            );
            assert.strictEqual(extraerNotaTransferencia('Nota manual antigua'), 'Nota manual antigua');
        });

        it('resolverParejaTransferencia debe emparejar por transferencia_id, grupo_pago_id y fallback legacy', () => {
            const salida = {
                id: 26483,
                tipo: 'out',
                monto: 20000,
                fecha: '2026-12-10',
                cuenta_id: 1,
                estado: 'open',
                categoria: 'Transferencia',
                transferencia_id: '78c272aa-b556-4883-95cb-6465dcabb288',
                grupo_pago_id: '78c272aa-b556-4883-95cb-6465dcabb288'
            };
            const entrada = {
                id: 26484,
                tipo: 'in',
                monto: 20000,
                fecha: '2026-12-10',
                cuenta_id: 22,
                estado: 'open',
                categoria: 'Transferencia',
                transferencia_id: '78c272aa-b556-4883-95cb-6465dcabb288',
                grupo_pago_id: '78c272aa-b556-4883-95cb-6465dcabb288'
            };

            const resDesdeEntrada = resolverParejaTransferencia(entrada, [salida, entrada]);
            assert.strictEqual(resDesdeEntrada.parejaEncontrada, true);
            assert.strictEqual(resDesdeEntrada.origen.id, 26483);
            assert.strictEqual(resDesdeEntrada.destino.id, 26484);

            // Caso legacy sin UUID
            const legacyOut = {
                id: 25989,
                tipo: 'out',
                monto: 20000,
                fecha: '2026-09-05',
                cuenta_id: 1,
                estado: 'open',
                categoria: 'Transferencia',
                transferencia_id: null,
                grupo_pago_id: null,
                created_at: '2026-09-06T00:57:14.562Z'
            };
            const legacyIn = {
                id: 25990,
                tipo: 'in',
                monto: 20000,
                fecha: '2026-09-05',
                cuenta_id: 22,
                estado: 'open',
                categoria: 'Transferencia',
                transferencia_id: null,
                grupo_pago_id: null,
                created_at: '2026-09-06T00:57:14.753Z'
            };
            const resLegacy = resolverParejaTransferencia(legacyIn, [legacyOut, legacyIn]);
            assert.strictEqual(resLegacy.parejaEncontrada, true);
            assert.strictEqual(resLegacy.origen.id, 25989);
            assert.strictEqual(resLegacy.destino.id, 25990);
        });

        it('evaluarConciliacionTransferencia debe bloquear si cualquiera de las dos patas está conciliada', () => {
            const cuentas = [
                { id: 1, nombre: 'AAACaja general' },
                { id: 23, nombre: 'DaviPlata' }
            ];
            const origenNoConc = { id: 26444, cuenta_id: 1, conciliacion_id: null, conciliado_en: null };
            const destinoConc = { id: 26445, cuenta_id: 23, conciliacion_id: 97, conciliado_en: null };

            const evalParcial = evaluarConciliacionTransferencia(origenNoConc, destinoConc, cuentas);
            assert.strictEqual(evalParcial.estaConciliada, true);
            assert.deepStrictEqual(evalParcial.cuentasConciliadas, ['DaviPlata']);

            const evalLibre = evaluarConciliacionTransferencia(origenNoConc, { id: 26484, cuenta_id: 23, conciliacion_id: null }, cuentas);
            assert.strictEqual(evalLibre.estaConciliada, false);
            assert.deepStrictEqual(evalLibre.cuentasConciliadas, []);
        });
    });
});
