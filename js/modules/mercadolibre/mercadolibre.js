// js/modules/mercadolibre/mercadolibre.js
// Orquestador principal del módulo Mercado Libre en D:\Contable

import { MercadoLibreData } from './mercadolibre.data.js';
import { MercadoLibreTemplates } from './mercadolibre.templates.js';
import { MercadoLibreEvents } from './mercadolibre.events.js';

export const MercadoLibreModule = {
    element: null,

    state: {
        currentTab: 'publicaciones',
        searchQuery: '',
        filtroEstado: 'todas',
        setupRequired: false,
        setupError: null,
        estado: {},
        publicaciones: [],
        productos: [],
        filtered: [],
        kpis: {}
    },

    async init(element = null) {
        this.element = element || document.getElementById('view-viewport');
        if (!this.element) return;

        this.element.innerHTML = `
            <div class="dash-layout p-4 text-center" style="max-width: 1320px; margin: 0 auto;">
                <div class="py-5">
                    <div class="spinner-border text-primary" role="status" style="width: 2.5rem; height: 2.5rem;"></div>
                    <p class="mt-3 text-muted fw-medium" style="font-size: 14px;">Cargando publicaciones y costos FIFO...</p>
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
        this.state.kpis = MercadoLibreData.calcularKpis(datos.publicaciones);
        this.state.filtered = MercadoLibreData.filtrar(
            this.state.publicaciones,
            this.state.currentTab,
            this.state.searchQuery,
            this.state.filtroEstado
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
            this.state.filtroEstado
        );
        const container = this.element.querySelector('#ml-tab-content');
        if (container) {
            container.innerHTML = MercadoLibreTemplates.renderTabContent(this.state);
        }
    },

    async recargar() {
        await this.cargarDatos();
        this.render();
        MercadoLibreEvents.bind(this);
    }
};

export default MercadoLibreModule;
export const init = (el) => MercadoLibreModule.init(el);
