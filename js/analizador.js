
// ============================================
// ANALIZADOR CONTABLE - OBRA VS PROCESO
// Versión corregida 2.0
// ============================================

// ============================================
// ESTADO GLOBAL
// ============================================
let datosObra = null;
let datosProceso = null;
let resultadoAnalisis = null;
let metadatosObra = null;

// ============================================
// UTILIDADES
// ============================================

// Convierte importes a números.
// Admite formatos: 1,234.56 y 1.234,56
function parsearMonto(valor) {
    if (valor === null || valor === undefined) return 0;

    let str = String(valor).trim();

    if (!str || str === '-') return 0;

    let negativo = false;

    if (str.startsWith('(') && str.endsWith(')')) {
        negativo = true;
        str = str.slice(1, -1);
    }

    if (str.startsWith('-')) {
        negativo = true;
        str = str.substring(1);
    }

    str = str.replace(/[₡$\s]/g, '');

    const coma = str.lastIndexOf(',');
    const punto = str.lastIndexOf('.');

    if (coma >= 0 && punto >= 0) {
        if (coma > punto) {
            str = str.replace(/\./g, '').replace(',', '.');
        } else {
            str = str.replace(/,/g, '');
        }
    } else if (coma >= 0) {
        const decimales = str.length - coma - 1;

        if (decimales === 2) {
            str = str.replace(',', '.');
        } else {
            str = str.replace(/,/g, '');
        }
    }

    str = str.replace(/[^0-9.]/g, '');

    const numero = Number(str);

    if (!Number.isFinite(numero)) return 0;

    return negativo ? -numero : numero;
}

function formatearMonto(n) {
    if (n === null || n === undefined || !Number.isFinite(Number(n))) {
        return '0.00';
    }

    return new Intl.NumberFormat('es-CR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(n);
}

function normalizarTexto(texto) {
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\uFFFD/g, '')
        .toUpperCase()
        .trim();
}

function escaparHTML(texto) {
    return String(texto ?? '').replace(/[&<>"']/g, caracter => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    })[caracter]);
}

// Lee archivos respetando UTF-8 y Windows-1252.
async function leerArchivo(file) {
    const buffer = await file.arrayBuffer();

    try {
        return new TextDecoder('utf-8', {
            fatal: true
        }).decode(buffer);
    } catch (error) {
        return new TextDecoder('windows-1252').decode(buffer);
    }
}

// ============================================
// EXTRAER METADATOS
// ============================================

function extraerMetadatos(texto) {
    const primeraLinea = texto.split(/\r?\n/)[0];

    if (!primeraLinea) return null;

    const campos = primeraLinea.split('\t');

    const idxProyecto = campos.findIndex(c =>
        normalizarTexto(c) === 'PROYECTO:'
    );

    const idxObra = campos.findIndex(c =>
        normalizarTexto(c) === 'OBRA:'
    );

    const proyecto = idxProyecto >= 0
        ? campos[idxProyecto + 1]
        : 'N/A';

    const obra = idxObra >= 0
        ? campos[idxObra + 1]
        : 'N/A';

    let nombreObra = 'N/A';

    if (idxObra >= 0 && campos[idxObra + 2]) {
        nombreObra = campos[idxObra + 2]
            .replace(/COSTOS DE OBRA\s*/i, '')
            .trim();
    }

    return {
        proyecto: proyecto?.trim() || 'N/A',
        obra: obra?.trim() || 'N/A',
        nombreObra: nombreObra || 'N/A'
    };
}

function actualizarTituloProyecto(meta) {
    const spanInfo = document.getElementById('infoProyecto');

    if (!spanInfo || !meta) return;

    spanInfo.innerHTML = `
        <i class="bi bi-building"></i>
        Proyecto <strong>${escaparHTML(meta.proyecto)}</strong> -
        Obra <strong>${escaparHTML(meta.obra)}</strong>
        (${escaparHTML(meta.nombreObra)})
    `;

    document.title =
        `Analizador Contable - Proyecto ${meta.proyecto} - Obra ${meta.obra}`;
}

// ============================================
// PARSER OBRA.TXT
// ============================================

function parsearObra(texto) {
    console.log('[OBRA] Iniciando parseo...');

    const lineas = texto.split(/\r?\n/).filter(l => l.trim());

    const categorias = [];

    let categoriaActual = null;
    let totalObra = 0;
    let movimientosLeidos = 0;

    for (const linea of lineas) {
        const campos = linea.split('\t');

        const idxMontoTotal = campos.findIndex(c =>
            normalizarTexto(c) === 'MONTO TOTAL'
        );

        if (idxMontoTotal < 0) continue;

        const contenido = campos.slice(idxMontoTotal + 1);

        // En las filas de categorías aparece el encabezado
        // Movimiento, que marca el final de sus datos.
        let idxFin = contenido.findIndex(c =>
            normalizarTexto(c) === 'MOVIMIENTO' ||
            normalizarTexto(c).includes('COSTOS DE OBRA')
        );

        if (idxFin < 0) {
            idxFin = contenido.length;
        }

        const datos = contenido
            .slice(0, idxFin)
            .map(c => c.trim());

        if (datos.length < 5) continue;

        const primerCampo = datos[0];
        const primerNormalizado = normalizarTexto(primerCampo);

        // ----------------------------------------
        // MOVIMIENTOS
        // ----------------------------------------

        const esSalida = primerNormalizado === 'SALIDA';
        const esManoObra = primerNormalizado === 'SALIDA M.O.';
        const esDevolucion = primerNormalizado.startsWith('DEVOLUCION');

        if (esSalida || esManoObra || esDevolucion) {

            const tipo = primerCampo;
            const codigo = datos[1];
            const fecha = datos[2];

            const cantidad = parsearMonto(datos[3]);
            const unidad = datos[4];

            // IMPORTANTE:
            // SALIDA normal y DEVOLUCION:
            // El monto total está en datos[5].
            //
            // SALIDA M.O.:
            // El monto total está en datos[6].
            //
            // Se respeta la estructura real del TXT.

            const montoTotal = parsearMonto(
                esManoObra ? datos[6] : datos[5]
            );

            if (!codigo || !Number.isFinite(montoTotal)) continue;

            const movimiento = {
                tipo,
                codigo: String(codigo).trim(),
                fecha,
                cantidad,
                unidad,
                montoTotal: Math.abs(montoTotal)
            };

            if (categoriaActual) {
                categoriaActual.movimientos.push(movimiento);
            }

            movimientosLeidos++;

            continue;
        }

        // ----------------------------------------
        // CATEGORÍAS
        // ----------------------------------------

        if (/^\d+$/.test(primerCampo)) {

            const codigo = primerCampo;
            const nombre = datos[1];

            const cantidad = parsearMonto(datos[2]);
            const unidad = datos[3];
            const montoUnitario = parsearMonto(datos[4]);
            const montoTotal = parsearMonto(datos[5]);

            categoriaActual = {
                codigo,
                nombre,
                cantidad,
                unidad,
                montoUnitario,
                montoTotal,
                movimientos: []
            };

            categorias.push(categoriaActual);

            // El total de OBRA se obtiene de las categorías,
            // no sumando nuevamente sus movimientos.
            totalObra += montoTotal;
        }
    }

    console.log('[OBRA] Categorías:', categorias.length);
    console.log('[OBRA] Movimientos:', movimientosLeidos);
    console.log('[OBRA] Total:', totalObra);

    if (categorias.length === 0) {
        throw new Error(
            'No se encontraron categorías en el archivo OBRA. Verifique el TXT.'
        );
    }

    return {
        categorias,
        totalGeneral: totalObra,
        movimientosLeidos
    };
}

// ============================================
// PARSER PROCESO.TXT
// ============================================

function parsearProceso(texto) {
    console.log('[PROCESO] Iniciando parseo...');

    const lineas = texto.split(/\r?\n/).filter(l => l.trim());

    const asientos = [];

    let totalDebitos = 0;
    let totalCreditos = 0;
    let saldoFinal = 0;

    let cuentaEncontrada = false;
    let cuentaContable = '';
    let descripcionCuenta = '';

    for (const linea of lineas) {

        const campos = linea.split('\t');

        // Localizar la columna Saldo del encabezado.
        const idxSaldo = campos.findIndex(c =>
            normalizarTexto(c) === 'SALDO'
        );

        if (idxSaldo < 0) continue;

        const datos = campos
            .slice(idxSaldo + 1)
            .map(c => c.trim());

        if (datos.length < 5) continue;

        const primerCampo = datos[0];

        // ----------------------------------------
        // FILA DE TOTALES DE LA CUENTA
        // ----------------------------------------

        if (/^\d{2}-\d{2}-\d{2}-\d{2}-\d{2}$/.test(primerCampo)) {

            const descripcion = datos[1] || '';

            if (
                normalizarTexto(descripcion).includes('PRODUCTO EN PROCESO')
            ) {

                cuentaContable = primerCampo;
                descripcionCuenta = descripcion;

                totalDebitos = parsearMonto(datos[2]);
                totalCreditos = parsearMonto(datos[3]);
                saldoFinal = parsearMonto(datos[4]);

                cuentaEncontrada = true;

                console.log('[PROCESO] Cuenta:', cuentaContable);
                console.log('[PROCESO] Débitos:', totalDebitos);
                console.log('[PROCESO] Créditos:', totalCreditos);
                console.log('[PROCESO] Saldo:', saldoFinal);
            }

            continue;
        }

        // ----------------------------------------
        // MOVIMIENTOS CONTABLES
        // ----------------------------------------

        if (/^\d{2}-\d{2}-\d{4}$/.test(primerCampo)) {

            const fecha = primerCampo;
            const numero = datos[1] || '';
            const descripcion = datos[2] || '';

            const debitos = parsearMonto(datos[4]);
            const creditos = parsearMonto(datos[5]);
            const saldo = parsearMonto(datos[6]);

            asientos.push({
                fecha,
                numero,
                descripcion,
                debitos,
                creditos,
                saldo
            });
        }
    }

    console.log('[PROCESO] Asientos:', asientos.length);

    if (!cuentaEncontrada) {
        throw new Error(
            'No se encontró la cuenta PRODUCTO EN PROCESO. Revise el archivo.'
        );
    }

    if (asientos.length === 0) {
        throw new Error(
            'No se encontraron movimientos contables en PROCESO.'
        );
    }

    return {
        asientos,
        totalDebitos,
        totalCreditos,
        saldoFinal,
        cuentaContable,
        descripcionCuenta,
        movimientosLeidos: asientos.length
    };
}

// ============================================
// MOTOR DE COMPARACIÓN
// ============================================

function compararArchivos(obra, proceso) {

    console.log('[COMPARACIÓN] Iniciando...');

    const reqMap = new Map();

    const movimientosObraNoComparables = [];

    // ----------------------------------------
    // LEER MOVIMIENTOS DE OBRA
    // ----------------------------------------

    for (const cat of obra.categorias) {

        for (const mov of cat.movimientos) {

            const tipoNormalizado = normalizarTexto(mov.tipo);

            // Las salidas de mano de obra no son requisiciones
            // de bodega. Se separan para evitar falsas diferencias.

            if (tipoNormalizado === 'SALIDA M.O.') {

                movimientosObraNoComparables.push({
                    ...mov,
                    categoria: cat.nombre
                });

                continue;
            }

            const esDevolucion =
                tipoNormalizado.startsWith('DEVOLUCION');

            const key = String(mov.codigo).trim();

            if (!reqMap.has(key)) {

                reqMap.set(key, {
                    codigo: key,
                    tipo: mov.tipo,
                    fecha: mov.fecha,
                    categoria: cat.nombre,
                    montoObra: 0,
                    montoProceso: 0,
                    encontradoObra: true,
                    encontradoProceso: false
                });
            }

            const registro = reqMap.get(key);

            // Si hay varios movimientos con el mismo código,
            // se acumulan correctamente.

            registro.montoObra += esDevolucion
                ? -Math.abs(mov.montoTotal)
                : Math.abs(mov.montoTotal);
        }
    }

    // ----------------------------------------
    // LEER MOVIMIENTOS DE PROCESO
    // ----------------------------------------

    for (const asiento of proceso.asientos) {

        const descripcion = normalizarTexto(asiento.descripcion);

        const matchRequisicion =
            descripcion.match(/\bREQUISICION\s*#?\s*(\d+)/);

        const matchDevolucion =
            descripcion.match(/\bDEVOLUCION\s*#?\s*(\d+)/);

        if (matchRequisicion || matchDevolucion) {

            const esDevolucion = !!matchDevolucion;

            const codigo = esDevolucion
                ? matchDevolucion[1]
                : matchRequisicion[1];

            // Requisiciones: débito positivo.
            // Devoluciones: crédito negativo.

            const monto = esDevolucion
                ? -Math.abs(asiento.creditos || asiento.debitos)
                : Math.abs(asiento.debitos || asiento.creditos);

            if (reqMap.has(codigo)) {

                const registro = reqMap.get(codigo);

                registro.montoProceso += monto;
                registro.encontradoProceso = true;

            } else {

                reqMap.set(codigo, {
                    codigo,
                    tipo: esDevolucion ? 'DEVOLUCIÓN' : 'SALIDA',
                    fecha: asiento.fecha,
                    categoria: 'Sin categoría en OBRA',
                    montoObra: 0,
                    montoProceso: monto,
                    encontradoObra: false,
                    encontradoProceso: true
                });
            }
        }
    }

    // ----------------------------------------
    // CLASIFICAR RESULTADOS
    // ----------------------------------------

    const coincidencias = [];
    const diferencias = [];
    const faltantesObra = [];
    const faltantesProceso = [];

    let diferenciaRequisiciones = 0;

    for (const req of reqMap.values()) {

        req.diferencia = Math.abs(
            req.montoObra - req.montoProceso
        );

        if (!req.encontradoObra) {
            faltantesObra.push(req);
        }

        if (!req.encontradoProceso) {
            faltantesProceso.push(req);
        }

        if (req.diferencia < 0.02) {
            coincidencias.push(req);
        } else {
            diferencias.push(req);

            diferenciaRequisiciones +=
                req.montoProceso - req.montoObra;
        }
    }

    // ----------------------------------------
    // ASIENTOS ESPECIALES
    // ----------------------------------------

    const asientosEspeciales = proceso.asientos.filter(a => {

        const descripcion = normalizarTexto(a.descripcion);

        return !/\bREQUISICION\s*#?\s*\d+/.test(descripcion) &&
               !/\bDEVOLUCION\s*#?\s*\d+/.test(descripcion);
    });

    // ----------------------------------------
    // DIFERENCIA GENERAL
    // ----------------------------------------

    const diferenciaTotal =
        proceso.saldoFinal - obra.totalGeneral;

    const totalMovimientosProceso = asientosEspeciales.reduce(
        (suma, a) => suma + a.debitos - a.creditos,
        0
    );

    const totalManoObra = movimientosObraNoComparables.reduce(
        (suma, m) => suma + m.montoTotal,
        0
    );

    const diferenciaAritmeticaProceso =
        proceso.totalDebitos -
        proceso.totalCreditos -
        proceso.saldoFinal;

    const conciliacionCorrecta =
        Math.abs(diferenciaTotal) < 0.02 &&
        diferencias.length === 0 &&
        asientosEspeciales.length === 0;

    console.log('[COMPARACIÓN] Coincidencias:', coincidencias.length);
    console.log('[COMPARACIÓN] Diferencias:', diferencias.length);
    console.log('[COMPARACIÓN] Faltantes OBRA:', faltantesObra.length);
    console.log('[COMPARACIÓN] Faltantes PROCESO:', faltantesProceso.length);
    console.log('[COMPARACIÓN] Diferencia total:', diferenciaTotal);

    return {

        requisiciones: Array.from(reqMap.values()),

        coincidencias,
        diferencias,

        faltantesObra,
        faltantesProceso,

        diferenciaRequisiciones,
        diferenciaTotal,

        asientosEspeciales,
        movimientosObraNoComparables,

        totalMovimientosProceso,
        totalManoObra,

        totalObra: obra.totalGeneral,
        totalProceso: proceso.saldoFinal,

        totalDebitos: proceso.totalDebitos,
        totalCreditos: proceso.totalCreditos,

        diferenciaAritmeticaProceso,

        cuentaContable: proceso.cuentaContable,

        conciliacionCorrecta,

        cantidadCategorias: obra.categorias.length,
        cantidadAsientos: proceso.asientos.length
    };
}

// ============================================
// RENDERIZADO
// ============================================

function renderizarResultados(resultado) {

    console.log('[RENDER] Iniciando...');

    const divResultados = document.getElementById('resultados');

    if (!divResultados) {
        alert('No se encontró el contenedor de resultados.');
        return;
    }

    divResultados.style.display = 'block';

    // ----------------------------------------
    // TARJETAS SUPERIORES
    // ----------------------------------------

    document.getElementById('totalObra').textContent =
        '₡' + formatearMonto(resultado.totalObra);

    document.getElementById('totalProceso').textContent =
        '₡' + formatearMonto(resultado.totalProceso);

    document.getElementById('totalDiferencia').textContent =
        '₡' + formatearMonto(resultado.diferenciaTotal);

    document.getElementById('totalCuadradas').textContent =
        `${resultado.coincidencias.length} / ${resultado.requisiciones.length}`;

    const cardDiff = document.getElementById('cardDiferencia');

    cardDiff.className =
        'card shadow-sm h-100 ' +
        (Math.abs(resultado.diferenciaTotal) < 0.02
            ? 'text-bg-success'
            : 'text-bg-danger');

    // ----------------------------------------
    // RESUMEN GENERAL
    // ----------------------------------------

    const estadoGeneral = resultado.conciliacionCorrecta
        ? `
            <div class="alert alert-success">
                <i class="bi bi-check-circle"></i>
                <strong>Conciliación correcta.</strong>
                Los controles generales no muestran diferencias.
            </div>
        `
        : `
            <div class="alert alert-danger">
                <i class="bi bi-exclamation-triangle"></i>
                <strong>ATENCIÓN: EXISTEN DIFERENCIAS CONTABLES.</strong>
                No se debe considerar esta conciliación como correcta.
            </div>
        `;

    document.getElementById('contenidoResumen').innerHTML = `

        ${estadoGeneral}

        <div class="alert alert-info mb-3">

            <h6><i class="bi bi-info-circle"></i> Resumen del análisis</h6>

            <p class="mb-1">
                <strong>Total OBRA:</strong>
                ₡${formatearMonto(resultado.totalObra)}
            </p>

            <p class="mb-1">
                <strong>Total PROCESO:</strong>
                ₡${formatearMonto(resultado.totalProceso)}
            </p>

            <p class="mb-1">
                <strong>Diferencia general:</strong>
                ₡${formatearMonto(resultado.diferenciaTotal)}
            </p>

            <p class="mb-1">
                <strong>Diferencia de requisiciones:</strong>
                ₡${formatearMonto(resultado.diferenciaRequisiciones)}
            </p>

            <p class="mb-1">
                <strong>Cuenta contable:</strong>
                ${escaparHTML(resultado.cuentaContable)}
            </p>

            <p class="mb-1">
                <strong>Requisiciones cuadradas:</strong>
                ${resultado.coincidencias.length}
            </p>

            <p class="mb-1">
                <strong>Requisiciones con diferencias:</strong>
                ${resultado.diferencias.length}
            </p>

            <p class="mb-1">
                <strong>Faltantes en OBRA:</strong>
                ${resultado.faltantesObra.length}
            </p>

            <p class="mb-1">
                <strong>Faltantes en PROCESO:</strong>
                ${resultado.faltantesProceso.length}
            </p>

            <p class="mb-1">
                <strong>Asientos especiales:</strong>
                ${resultado.asientosEspeciales.length}
            </p>

            <p class="mb-1">
                <strong>Movimientos de mano de obra separados:</strong>
                ${resultado.movimientosObraNoComparables.length}
            </p>

            <p class="mb-0">
                <strong>Débitos menos créditos menos saldo:</strong>
                ₡${formatearMonto(resultado.diferenciaAritmeticaProceso)}
            </p>

        </div>

        ${resultado.asientosEspeciales.length > 0 ? `

            <h6 class="mt-4">
                <i class="bi bi-exclamation-circle"></i>
                Asientos especiales de PROCESO
            </h6>

            <div class="table-responsive">

                <table class="table table-sm table-striped">

                    <thead>
                        <tr>
                            <th>Fecha</th>
                            <th>Número</th>
                            <th>Descripción</th>
                            <th class="text-end">Débitos</th>
                            <th class="text-end">Créditos</th>
                        </tr>
                    </thead>

                    <tbody>

                        ${resultado.asientosEspeciales.map(a => `

                            <tr>
                                <td>${escaparHTML(a.fecha)}</td>
                                <td>${escaparHTML(a.numero)}</td>
                                <td>${escaparHTML(a.descripcion)}</td>

                                <td class="text-end">
                                    ${a.debitos
                                        ? '₡' + formatearMonto(a.debitos)
                                        : '-'}
                                </td>

                                <td class="text-end">
                                    ${a.creditos
                                        ? '₡' + formatearMonto(a.creditos)
                                        : '-'}
                                </td>
                            </tr>

                        `).join('')}

                    </tbody>

                </table>

            </div>

        ` : ''}

        ${resultado.movimientosObraNoComparables.length > 0 ? `

            <h6 class="mt-4">
                Movimientos de mano de obra de OBRA
            </h6>

            <div class="table-responsive">

                <table class="table table-sm table-striped">

                    <thead>
                        <tr>
                            <th>Código</th>
                            <th>Fecha</th>
                            <th>Categoría</th>
                            <th class="text-end">Monto</th>
                        </tr>
                    </thead>

                    <tbody>

                        ${resultado.movimientosObraNoComparables.map(m => `

                            <tr>
                                <td>${escaparHTML(m.codigo)}</td>
                                <td>${escaparHTML(m.fecha)}</td>
                                <td>${escaparHTML(m.categoria)}</td>
                                <td class="text-end">
                                    ₡${formatearMonto(m.montoTotal)}
                                </td>
                            </tr>

                        `).join('')}

                    </tbody>

                </table>

            </div>

        ` : ''}

    `;

    // ----------------------------------------
    // COINCIDENCIAS
    // ----------------------------------------

    document.getElementById('contenidoCuadradas').innerHTML = `

        <div class="alert alert-success">
            <i class="bi bi-check-circle"></i>

            <strong>${resultado.coincidencias.length}</strong>
            requisiciones cuadradas.
        </div>

        <div class="table-responsive">

            <table class="table table-hover table-sm">

                <thead>
                    <tr>
                        <th>Código</th>
                        <th>Tipo</th>
                        <th>Fecha</th>
                        <th>Categoría</th>
                        <th class="text-end">Monto OBRA</th>
                        <th class="text-end">Monto PROCESO</th>
                    </tr>
                </thead>

                <tbody>

                    ${resultado.coincidencias.map(r => `

                        <tr>
                            <td><strong>#${escaparHTML(r.codigo)}</strong></td>
                            <td>${escaparHTML(r.tipo)}</td>
                            <td>${escaparHTML(r.fecha)}</td>
                            <td>${escaparHTML(r.categoria)}</td>

                            <td class="text-end">
                                ₡${formatearMonto(r.montoObra)}
                            </td>

                            <td class="text-end">
                                ₡${formatearMonto(r.montoProceso)}
                            </td>
                        </tr>

                    `).join('')}

                </tbody>

            </table>

        </div>

    `;

    // ----------------------------------------
    // DIFERENCIAS
    // ----------------------------------------

    const hayDiferencias =
        resultado.diferencias.length > 0 ||
        Math.abs(resultado.diferenciaTotal) >= 0.02 ||
        resultado.asientosEspeciales.length > 0;

    if (!hayDiferencias) {

        document.getElementById('contenidoDiferencias').innerHTML = `

            <div class="alert alert-success">
                <i class="bi bi-check-circle"></i>
                ¡Sin diferencias detectadas!
            </div>

        `;

    } else {

        document.getElementById('contenidoDiferencias').innerHTML = `

            <div class="alert alert-danger">

                <i class="bi bi-exclamation-triangle"></i>

                <strong>Se encontraron diferencias contables.</strong>

                <p class="mb-0 mt-2">
                    Diferencia general:
                    ₡${formatearMonto(resultado.diferenciaTotal)}
                </p>

            </div>

            <h6>Requisiciones con diferencias</h6>

            <div class="table-responsive">

                <table class="table table-hover table-sm">

                    <thead>
                        <tr>
                            <th>Código</th>
                            <th>Tipo</th>
                            <th>Fecha</th>
                            <th>Categoría</th>
                            <th class="text-end">OBRA</th>
                            <th class="text-end">PROCESO</th>
                            <th class="text-end">Diferencia</th>
                        </tr>
                    </thead>

                    <tbody>

                        ${resultado.diferencias.map(r => `

                            <tr>
                                <td><strong>#${escaparHTML(r.codigo)}</strong></td>
                                <td>${escaparHTML(r.tipo)}</td>
                                <td>${escaparHTML(r.fecha)}</td>
                                <td>${escaparHTML(r.categoria)}</td>

                                <td class="text-end">
                                    ₡${formatearMonto(r.montoObra)}
                                </td>

                                <td class="text-end">
                                    ₡${formatearMonto(r.montoProceso)}
                                </td>

                                <td class="text-end text-danger">
                                    ₡${formatearMonto(r.montoProceso - r.montoObra)}
                                </td>
                            </tr>

                        `).join('')}

                    </tbody>

                </table>

            </div>

            ${resultado.faltantesObra.length > 0 ? `

                <h6 class="mt-4">
                    Movimientos que faltan en PROCESO
                </h6>

                <div class="table-responsive">

                    <table class="table table-sm table-striped">

                        <thead>
                            <tr>
                                <th>Código</th>
                                <th>Tipo</th>
                                <th>Categoría</th>
                                <th class="text-end">Monto OBRA</th>
                            </tr>
                        </thead>

                        <tbody>

                            ${resultado.faltantesObra.map(r => `

                                <tr>
                                    <td>#${escaparHTML(r.codigo)}</td>
                                    <td>${escaparHTML(r.tipo)}</td>
                                    <td>${escaparHTML(r.categoria)}</td>
                                    <td class="text-end">
                                        ₡${formatearMonto(r.montoObra)}
                                    </td>
                                </tr>

                            `).join('')}

                        </tbody>

                    </table>

                </div>

            ` : ''}

            ${resultado.faltantesProceso.length > 0 ? `

                <h6 class="mt-4">
                    Movimientos que faltan en OBRA
                </h6>

                <div class="table-responsive">

                    <table class="table table-sm table-striped">

                        <thead>
                            <tr>
                                <th>Código</th>
                                <th>Tipo</th>
                                <th>Fecha</th>
                                <th class="text-end">Monto PROCESO</th>
                            </tr>
                        </thead>

                        <tbody>

                            ${resultado.faltantesProceso.map(r => `

                                <tr>
                                    <td>#${escaparHTML(r.codigo)}</td>
                                    <td>${escaparHTML(r.tipo)}</td>
                                    <td>${escaparHTML(r.fecha)}</td>
                                    <td class="text-end">
                                        ₡${formatearMonto(r.montoProceso)}
                                    </td>
                                </tr>

                            `).join('')}

                        </tbody>

                    </table>

                </div>

            ` : ''}

        `;
    }

    console.log('[RENDER] Completado');
}

// ============================================
// EXPORTACIÓN CSV
// ============================================

function exportarCSV() {

    if (!resultadoAnalisis) return;

    let csv = [
        'Codigo,Tipo,Fecha,Categoria,Monto Obra,Monto Proceso,Diferencia,Estado'
    ].join('\n') + '\n';

    for (const r of resultadoAnalisis.requisiciones) {

        const estado = r.diferencia < 0.02
            ? 'OK'
            : 'DIFERENCIA';

        csv += [
            r.codigo,
            `"${String(r.tipo).replace(/"/g, '""')}"`,
            `"${String(r.fecha).replace(/"/g, '""')}"`,
            `"${String(r.categoria).replace(/"/g, '""')}"`,
            r.montoObra.toFixed(2),
            r.montoProceso.toFixed(2),
            r.diferencia.toFixed(2),
            estado
        ].join(',') + '\n';
    }

    const blob = new Blob(
        ['\uFEFF' + csv],
        { type: 'text/csv;charset=utf-8;' }
    );

    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = 'analisis_contable.csv';
    a.click();

    URL.revokeObjectURL(url);
}

// ============================================
// EXPORTACIÓN JSON
// ============================================

function exportarJSON() {

    if (!resultadoAnalisis) return;

    const blob = new Blob(
        [JSON.stringify(resultadoAnalisis, null, 2)],
        { type: 'application/json' }
    );

    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = 'analisis_contable.json';
    a.click();

    URL.revokeObjectURL(url);
}

// ============================================
// INICIALIZACIÓN
// ============================================

document.addEventListener('DOMContentLoaded', function() {

    console.log('=== ANALIZADOR CONTABLE 2.0 ===');

    const fileObra = document.getElementById('fileObra');
    const fileProceso = document.getElementById('fileProceso');

    const btnAnalizar = document.getElementById('btnAnalizar');
    const btnLimpiar = document.getElementById('btnLimpiar');

    const btnExportarCSV =
        document.getElementById('btnExportarCSV');

    const btnExportarJSON =
        document.getElementById('btnExportarJSON');

    if (!fileObra || !fileProceso || !btnAnalizar) {

        console.error('Faltan elementos del HTML.');
        return;
    }

    function validarArchivos() {

        const listos =
            fileObra.files.length > 0 &&
            fileProceso.files.length > 0;

        btnAnalizar.disabled = !listos;
    }

    fileObra.addEventListener('change', validarArchivos);
    fileProceso.addEventListener('change', validarArchivos);

    // ----------------------------------------
    // ANALIZAR
    // ----------------------------------------

    btnAnalizar.addEventListener('click', async function() {

        try {

            if (!fileObra.files[0] || !fileProceso.files[0]) {
                alert('Selecciona ambos archivos.');
                return;
            }

            btnAnalizar.disabled = true;

            btnAnalizar.innerHTML = `
                <span class="spinner-border spinner-border-sm"></span>
                Analizando...
            `;

            const textoObra = await leerArchivo(fileObra.files[0]);
            const textoProceso = await leerArchivo(fileProceso.files[0]);

            console.log('Archivos leídos correctamente.');

            metadatosObra = extraerMetadatos(textoObra);

            if (metadatosObra) {
                actualizarTituloProyecto(metadatosObra);
            }

            datosObra = parsearObra(textoObra);
            datosProceso = parsearProceso(textoProceso);

            resultadoAnalisis = compararArchivos(
                datosObra,
                datosProceso
            );

            renderizarResultados(resultadoAnalisis);

            console.log('=== ANÁLISIS FINALIZADO ===');

            console.table({
                TotalObra: resultadoAnalisis.totalObra,
                TotalProceso: resultadoAnalisis.totalProceso,
                Diferencia: resultadoAnalisis.diferenciaTotal,
                Coincidencias: resultadoAnalisis.coincidencias.length,
                Diferencias: resultadoAnalisis.diferencias.length,
                AsientosEspeciales: resultadoAnalisis.asientosEspeciales.length
            });

        } catch (error) {

            console.error('[ERROR]', error);

            alert(
                'No fue posible completar el análisis:\n\n' +
                error.message
            );

        } finally {

            btnAnalizar.disabled = !(
                fileObra.files.length > 0 &&
                fileProceso.files.length > 0
            );

            btnAnalizar.innerHTML =
                '<i class="bi bi-gear"></i> Analizar Archivos';
        }
    });

    // ----------------------------------------
    // LIMPIAR
    // ----------------------------------------

    if (btnLimpiar) {

        btnLimpiar.addEventListener('click', function() {

            fileObra.value = '';
            fileProceso.value = '';

            document.getElementById('resultados').style.display = 'none';

            btnAnalizar.disabled = true;

            datosObra = null;
            datosProceso = null;
            resultadoAnalisis = null;
            metadatosObra = null;

            document.getElementById('obraStatus').innerHTML = '';
            document.getElementById('procesoStatus').innerHTML = '';

            const spanInfo = document.getElementById('infoProyecto');

            if (spanInfo) {
                spanInfo.innerHTML = 'Sin archivos cargados';
            }

            document.title = 'Analizador Contable';
        });
    }

    // ----------------------------------------
    // EXPORTACIONES
    // ----------------------------------------

    if (btnExportarCSV) {
        btnExportarCSV.addEventListener('click', exportarCSV);
    }

    if (btnExportarJSON) {
        btnExportarJSON.addEventListener('click', exportarJSON);
    }

    console.log('=== INICIALIZACIÓN COMPLETADA ===');

});
