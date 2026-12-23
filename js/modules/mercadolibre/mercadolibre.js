// js/modules/mercadolibre/mercadolibre.js
// Orquestador principal del módulo Mercado Libre en D:\Contable

import { MercadoLibreData } from './mercadolibre.data.js';
import { MercadoLibreTemplates } from './mercadolibre.templates.js';
import { MercadoLibreEvents } from './mercadolibre.events.js';

export const MercadoLibreModule = {
    element: null,
    _escHandler: null,

    state: {
        currentView: 'lista',
        currentTab: 'inventario',
        searchQuery: '',
        filtroEstado: 'todas',
        sortBy: 'antiguedad_desc',
        setupRequired: false,
        setupError: null,
        estado: {},
        publicaciones: [],
        productos: [],
        ordenes: [],
        filtered: [],
        kpis: {},
        analytics: {},
        selectedItem: null
    },

    async init(element = null) {
        this.element = element || document.getElementById('view-viewport');
        if (!this.element) return;

        this.element.innerHTML = `
            <div class="dash-layout p-4 text-center" style="max-width: 1320px; margin: 0 auto;">
                <div class="py-5">
                    <div class="spinner-border text-primary" role="status" style="width: 2.5rem; height: 2.5rem;"></div>
                    <p class="mt-3 text-muted fw-medium" style="font-size: 14px;">Cargando inventario ML, antigüedad y costos FIFO...</p>
                </div>
            </div>
        `;

        await this.cargarDatos();
        this.render();
        MercadoLibreEvents.bind(this);
    },

    async cargarDatos() {
        const datos = await MercadoLibreData.cargarDatosIniciales();
        this.state.setupRequired = datos.setupRequired;
        this.state.setupError = datos.setupError;
        this.state.estado = datos.estado;
        this.state.publicaciones = datos.publicaciones;
        this.state.productos = datos.productos;
        this.state.ordenes = datos.ordenes || [];
        this.state.kpis = MercadoLibreData.calcularKpis(this.state.publicaciones, this.state.ordenes);
        this.state.analytics = MercadoLibreData.calcularAnalitica(this.state.publicaciones, this.state.ordenes);
        this.state.filtered = MercadoLibreData.filtrar(
            this.state.publicaciones,
            this.state.currentTab,
            this.state.searchQuery,
            this.state.filtroEstado,
            this.state.sortBy
        );
    },

    render() {
        if (!this.element) return;
        this.element.innerHTML = MercadoLibreTemplates.renderLayout(this.state);
    },

    renderTab() {
        if (!this.element) return;
        this.state.filtered = MercadoLibreData.filtrar(
            this.state.publicaciones,
            this.state.currentTab,
            this.state.searchQuery,
            this.state.filtroEstado,
            this.state.sortBy
        );
        const container = this.element.querySelector('#ml-tab-content');
        if (container) {
            container.innerHTML = MercadoLibreTemplates.renderTabContent(this.state);
        }
    },

    renderAnalytics() {
        if (!this.element) return;
        const container = this.element.querySelector('#ml-analytics-container');
        if (container) {
            container.innerHTML = MercadoLibreTemplates.renderAnalytics(this.state);
        }
    },

    openDrawer(item) {
        if (!this.element || !item) return;
        this.state.selectedItem = item;
        const backdrop = this.element.querySelector('#ml-drawer-backdrop');
        const drawer = this.element.querySelector('#ml-drawer');
        const body = this.element.querySelector('#ml-drawer-body');
        const openBtn = this.element.querySelector('#btn-ml-drawer-open');

        if (body) body.innerHTML = MercadoLibreTemplates.renderDrawerContent(item);
        if (openBtn) {
            openBtn.href = item.permalink || '#';
            openBtn.style.display = item.permalink ? 'inline-flex' : 'none';
        }
        if (backdrop) backdrop.classList.add('show');
        if (drawer) drawer.classList.add('show');
    },

    closeDrawer() {
        if (!this.element) return;
        const backdrop = this.element.querySelector('#ml-drawer-backdrop');
        const drawer = this.element.querySelector('#ml-drawer');
        if (backdrop) backdrop.classList.remove('show');
        if (drawer) drawer.classList.remove('show');
        this.state.selectedItem = null;
    },

    async recargar() {
        this.closeDrawer();
        await this.cargarDatos();
        this.render();
        MercadoLibreEvents.bind(this);
    }
};

export default MercadoLibreModule;
export const init = (el) => MercadoLibreModule.init(el);
