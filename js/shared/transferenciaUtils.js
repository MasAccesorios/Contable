// js/shared/transferenciaUtils.js
// Helpers puros para resolver contrapartidas, notas y estado de conciliación de transferencias entre cuentas

export function extraerNotaTransferencia(observaciones) {
    const raw = String(observaciones || '').trim();
    if (!raw) return '';
    const sepIdx = raw.indexOf('—');
    if (sepIdx !== -1) {
        return raw.slice(sepIdx + 1).trim();
    }
    if (/^Transferencia\s+(a|desde)\s+/i.test(raw)) {
        return '';
    }
    return raw;
}

export function resolverParejaTransferencia(actual, candidatas = []) {
    if (!actual) return { origen: null, destino: null, parejaEncontrada: false };

    const esSalida = (r) => r?.tipo === 'out' || r?.tipo === 'egreso';
    const esEntrada = (r) => r?.tipo === 'in' || r?.tipo === 'ingreso';
    const actualEsSalida = esSalida(actual);
    const tipoOpuesto = (r) => (actualEsSalida ? esEntrada(r) : esSalida(r));

    const validas = (candidatas || []).filter(c =>
        c &&
        String(c.id) !== String(actual.id) &&
        c.estado !== 'anulado' &&
        tipoOpuesto(c)
    );

    let pareja = null;
    if (actual.transferencia_id) {
        pareja = validas.find(c => c.transferencia_id && String(c.transferencia_id) === String(actual.transferencia_id)) || null;
    }
    if (!pareja && actual.grupo_pago_id) {
        pareja = validas.find(c => c.grupo_pago_id && String(c.grupo_pago_id) === String(actual.grupo_pago_id)) || null;
    }
    if (!pareja) {
        const legacyMatches = validas.filter(c =>
            c.categoria === 'Transferencia' &&
            String(c.fecha) === String(actual.fecha) &&
            Number(c.monto) === Number(actual.monto)
        );
        if (legacyMatches.length > 0) {
            const actualTs = actual.created_at ? new Date(actual.created_at).getTime() : null;
            legacyMatches.sort((a, b) => {
                if (actualTs !== null && a.created_at && b.created_at) {
                    return Math.abs(new Date(a.created_at).getTime() - actualTs) - Math.abs(new Date(b.created_at).getTime() - actualTs);
                }
                return Math.abs(Number(a.id) - Number(actual.id)) - Math.abs(Number(b.id) - Number(actual.id));
            });
            pareja = legacyMatches[0];
        }
    }

    return {
        origen: actualEsSalida ? actual : pareja,
        destino: actualEsSalida ? pareja : actual,
        parejaEncontrada: Boolean(pareja)
    };
}

export function evaluarConciliacionTransferencia(origen, destino, cuentas = []) {
    const getNombre = (cuentaId) => {
        const c = (cuentas || []).find(x => String(x.id) === String(cuentaId));
        return c?.nombre || (cuentaId ? `Cuenta #${cuentaId}` : 'otra cuenta');
    };
    const isConc = (r) => Boolean(r && ((r.conciliacion_id !== null && r.conciliacion_id !== undefined) || r.conciliado_en));

    const cuentasConciliadas = [];
    if (isConc(origen)) cuentasConciliadas.push(getNombre(origen.cuenta_id));
    if (isConc(destino)) cuentasConciliadas.push(getNombre(destino.cuenta_id));

    return {
        estaConciliada: cuentasConciliadas.length > 0,
        cuentasConciliadas
    };
}
