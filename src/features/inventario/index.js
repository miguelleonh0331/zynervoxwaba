'use strict';

// Módulo inventario — catálogo que el chatbot ofrece al cliente:
// destinos (por zona), puntos de recojo y horarios de partida.
// Aislado por empresa, igual que el resto del esquema.

// El orden de cada catalogo se deduce del propio dato (alfabetico u hora),
// no de un numero que el usuario tenga que mantener a mano.
const TABLAS = {
  destinos: {
    sql: 'inv_destinos',
    // Sin 'cupos' ni 'precio': el stock vive en inv_salidas (por fecha) y el
    // precio en inv_paquetes (que es lo que realmente se vende).
    campos: ['nombre', 'zona', 'region', 'descripcion', 'duracion', 'activo'],
    obligatorio: 'nombre',
    orden: 'nombre ASC',
  },
  puntos: {
    sql: 'inv_puntos_recojo',
    campos: ['nombre', 'referencia', 'distrito', 'activo'],
    obligatorio: 'nombre',
    orden: 'nombre ASC',
  },
  horarios: {
    sql: 'inv_horarios',
    // hora_salida NULL es el horario flexible: va al final, no al principio.
    campos: ['etiqueta', 'hora_salida', 'activo'],
    obligatorio: 'etiqueta',
    orden: 'hora_salida IS NULL ASC, hora_salida ASC, etiqueta ASC',
  },
  vehiculos: {
    sql: 'inv_vehiculos',
    campos: ['placa', 'tipo', 'marca_modelo', 'capacidad', 'proveedor', 'contacto', 'notas', 'activo'],
    obligatorio: 'placa',
    orden: 'placa ASC',
  },
  // Conductores, guias y coordinadores en una sola tabla: se registran y se
  // asignan igual, solo cambia el rol.
  personal: {
    sql: 'inv_personal',
    campos: ['nombre', 'rol', 'dni', 'telefono', 'licencia', 'notas', 'activo'],
    obligatorio: 'nombre',
    orden: 'rol ASC, nombre ASC',
  },
};

const ZONAS = ['Sierra', 'Costa', 'Selva'];
const ROLES = ['conductor', 'guia', 'coordinador'];
const TIPOS_VEHICULO = ['Bus', 'Minibús', 'Van', 'Custer', 'Auto'];

function register(ctx) {
  const { api, db, requireSupervisor, resolveEmpresaId } = ctx;
  const requireUser=requireSupervisor;
  api.use(/^\/inventario(?:-|\/)/,requireSupervisor,async(req,res,next)=>{
    try{
      const empresa=guardEmpresa(req);
      const b=req.body||{};
      if(['POST','PUT'].includes(req.method)){
        const refs={destino_id:'inv_destinos',paquete_id:'inv_paquetes',punto_id:'inv_puntos_recojo',horario_id:'inv_horarios',vehiculo_id:'inv_vehiculos',conductor_id:'inv_personal',guia_id:'inv_personal',salida_id:'inv_salidas'};
        const check=async(table,id)=>{
          if(!Number.isSafeInteger(Number(id))||!await db.prepare('SELECT id FROM '+table+' WHERE id=? AND empresa_id=?').get(Number(id),empresa))throw Error('Referencia inválida');
        };
        for(const [k,t] of Object.entries(refs))if(b[k])await check(t,b[k]);
        if(Array.isArray(b.puntos))for(const id of b.puntos)await check('inv_puntos_recojo',id);
        if(b.pasajeros!=null&&(!Number.isSafeInteger(Number(b.pasajeros))||Number(b.pasajeros)<1))throw Error('Pasajeros inválidos');
      }
      next();
    }catch{res.status(400).json({error:'Comprueba la empresa y las referencias seleccionadas.'})}
  });

  function guardEmpresa(req) {
    const empresaId = resolveEmpresaId(req);
    if (!empresaId) { const e = new Error('Falta contexto de empresa'); e.status = 400; throw e; }
    return empresaId;
  }

  function defDe(nombre) {
    const def = TABLAS[nombre];
    if (!def) { const e = new Error('Catálogo desconocido'); e.status = 404; throw e; }
    return def;
  }

  // Un select vacio llega como '' y la columna espera NULL, no 0.
  function opcional(v) {
    const n = Number(v);
    return n > 0 ? n : null;
  }

  // Normaliza lo que llega del formulario al tipo que espera la columna.
  function valores(def, body) {
    return def.campos.map((campo) => {
      const v = body[campo];
      if (campo === 'activo') return v ? 1 : 0;
      if (campo === 'orden' || campo === 'cupos' || campo === 'capacidad') return Number(v || 0);
      if (campo === 'precio') return Number(v || 0);
      if (campo === 'rol') return ROLES.includes(v) ? v : ROLES[1];
      if (campo === 'tipo') return TIPOS_VEHICULO.includes(v) ? v : TIPOS_VEHICULO[0];
      if (campo === 'placa') return String(v || '').trim().toUpperCase();
      // Hora vacía = horario flexible; la columna acepta NULL.
      if (campo === 'hora_salida') return (v && String(v).trim()) ? String(v).trim() : null;
      if (campo === 'zona') return ZONAS.includes(v) ? v : ZONAS[0];
      return v == null ? '' : String(v).trim();
    });
  }

  // ------------------------------------------------------------- lectura
  api.get('/inventario/:catalogo', requireUser, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const def = defDe(req.params.catalogo);
      const soloActivos = req.query.activos === '1';
      const rows = await db.prepare(
        `SELECT * FROM ${def.sql}
          WHERE empresa_id=? ${soloActivos ? 'AND activo=1' : ''}
          ORDER BY ${def.orden}`
      ).all(empresaId);
      res.json(rows);
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  // ------------------------------------------------------------- alta
  api.post('/inventario/:catalogo', requireSupervisor, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const def = defDe(req.params.catalogo);
      const body = req.body || {};
      if (!body[def.obligatorio] || !String(body[def.obligatorio]).trim()) {
        return res.status(400).json({ error: `${def.obligatorio} es obligatorio` });
      }
      const columnas = ['empresa_id', ...def.campos].join(',');
      const marcas = ['?', ...def.campos.map(() => '?')].join(',');
      const r = await db.prepare(`INSERT INTO ${def.sql} (${columnas}) VALUES (${marcas})`)
        .run(empresaId, ...valores(def, body));
      res.status(201).json({ id: r.lastInsertRowid });
    } catch (err) {
      // Hoy solo la placa es unica; el mensaje generico seria incomprensible.
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'Ya existe un registro con ese dato (placa repetida).' });
      }
      res.status(err.status || 500).json({ error: err.message });
    }
  });

  // ------------------------------------------------------------- edición
  api.put('/inventario/:catalogo/:id', requireSupervisor, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const def = defDe(req.params.catalogo);
      const id = Number(req.params.id);
      if (!id) return res.status(400).json({ error: 'id inválido' });

      const sets = def.campos.map((c) => `${c}=?`).join(',');
      // El empresa_id del WHERE evita editar el inventario de otra empresa.
      const r = await db.prepare(`UPDATE ${def.sql} SET ${sets} WHERE id=? AND empresa_id=?`)
        .run(...valores(def, req.body || {}), id, empresaId);
      if (!r.changes) return res.status(404).json({ error: 'No encontrado' });
      res.json({ ok: true });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  // ------------------------------------------------------------- borrado
  api.delete('/inventario/:catalogo/:id', requireSupervisor, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const def = defDe(req.params.catalogo);
      const id = Number(req.params.id);
      if (!id) return res.status(400).json({ error: 'id inválido' });

      const r = await db.prepare(`DELETE FROM ${def.sql} WHERE id=? AND empresa_id=?`)
        .run(id, empresaId);
      if (!r.changes) return res.status(404).json({ error: 'No encontrado' });
      res.json({ ok: true });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  // ====================================================================
  // Paquetes: la combinacion vendible (destino + sus puntos + sus horarios).
  // ====================================================================

  // Lee los ids marcados en el formulario, sin confiar en lo que llegue.
  function idsDe(valor) {
    if (!Array.isArray(valor)) return [];
    return valor.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  }

  // Reemplaza los enlaces de un paquete (puntos u horarios).
  async function guardarEnlaces(tabla, columna, paqueteId, ids) {
    await db.prepare(`DELETE FROM ${tabla} WHERE paquete_id=?`).run(paqueteId);
    for (const id of ids) {
      await db.prepare(`INSERT IGNORE INTO ${tabla} (paquete_id, ${columna}) VALUES (?,?)`)
        .run(paqueteId, id);
    }
  }

  api.get('/inventario-paquetes', requireUser, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const rows = await db.prepare(
        `SELECT p.*, d.nombre AS destino_nombre, d.zona
           FROM inv_paquetes p
           JOIN inv_destinos d ON d.id = p.destino_id
          WHERE p.empresa_id=?
          ORDER BY p.nombre ASC`
      ).all(empresaId);

      // Cada paquete lleva sus puntos y horarios para pintar las casillas.
      for (const p of rows) {
        p.puntos = (await db.prepare(
          'SELECT punto_id FROM inv_paquete_puntos WHERE paquete_id=?'
        ).all(p.id)).map((x) => x.punto_id);
      }
      res.json(rows);
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  api.post('/inventario-paquetes', requireSupervisor, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const b = req.body || {};
      if (!b.nombre || !String(b.nombre).trim()) {
        return res.status(400).json({ error: 'nombre es obligatorio' });
      }
      if (!Number(b.destino_id)) {
        return res.status(400).json({ error: 'destino_id es obligatorio' });
      }
      const r = await db.prepare(
        `INSERT INTO inv_paquetes (empresa_id, destino_id, nombre, precio, costo, notas, activo)
         VALUES (?,?,?,?,?,?,?)`
      ).run(empresaId, Number(b.destino_id), String(b.nombre).trim(),
        Number(b.precio || 0), Number(b.costo || 0), b.notas || null, b.activo ? 1 : 0);

      await guardarEnlaces('inv_paquete_puntos', 'punto_id', r.lastInsertRowid, idsDe(b.puntos));
      res.status(201).json({ id: r.lastInsertRowid });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  api.put('/inventario-paquetes/:id', requireSupervisor, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const id = Number(req.params.id);
      const b = req.body || {};
      if (!id) return res.status(400).json({ error: 'id inválido' });

      const r = await db.prepare(
        `UPDATE inv_paquetes SET destino_id=?, nombre=?, precio=?, costo=?, notas=?, activo=?
          WHERE id=? AND empresa_id=?`
      ).run(Number(b.destino_id), String(b.nombre || '').trim(), Number(b.precio || 0),
        Number(b.costo || 0), b.notas || null, b.activo ? 1 : 0, id, empresaId);
      if (!r.changes) return res.status(404).json({ error: 'No encontrado' });

      await guardarEnlaces('inv_paquete_puntos', 'punto_id', id, idsDe(b.puntos));
      res.json({ ok: true });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  api.delete('/inventario-paquetes/:id', requireSupervisor, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const id = Number(req.params.id);
      if (!id) return res.status(400).json({ error: 'id inválido' });

      // Un paquete con salidas vendidas no se borra: se perderia el historico.
      const vendidas = await db.prepare(
        'SELECT COUNT(*) AS n FROM inv_salidas WHERE paquete_id=? AND cupos_tomados > 0'
      ).get(id);
      if (vendidas && vendidas.n > 0) {
        return res.status(409).json({
          error: 'Este paquete ya tiene salidas con cupos vendidos. Desactívalo en vez de eliminarlo.',
        });
      }

      const r = await db.prepare('DELETE FROM inv_paquetes WHERE id=? AND empresa_id=?')
        .run(id, empresaId);
      if (!r.changes) return res.status(404).json({ error: 'No encontrado' });

      await db.prepare('DELETE FROM inv_paquete_puntos WHERE paquete_id=?').run(id);
      await db.prepare('DELETE FROM inv_paquete_horarios WHERE paquete_id=?').run(id);
      await db.prepare('DELETE FROM inv_salidas WHERE paquete_id=?').run(id);
      res.json({ ok: true });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  // ====================================================================
  // Salidas: cada fecha concreta de un paquete. Aqui vive el stock.
  // ====================================================================

  api.get('/inventario-salidas', requireUser, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const where = ['s.empresa_id=?'];
      const params = [empresaId];

      if (req.query.paquete_id) { where.push('s.paquete_id=?'); params.push(Number(req.query.paquete_id)); }
      // desde=1 limita a hoy en adelante: lo que el chat puede ofrecer.
      if (req.query.desde === '1') where.push('s.fecha >= CURDATE()');
      if (req.query.disponibles === '1') where.push('s.activo=1 AND s.cupos_tomados < s.cupos_total');
      // con_ventas=1: solo salidas con al menos un pasajero vendido — es el
      // filtro del modulo Viajes (proximos paquetes vendidos, para armar
      // el manifiesto de pasajeros).
      if (req.query.con_ventas === '1') where.push('s.cupos_tomados > 0');

      const rows = await db.prepare(
        `SELECT s.*, (s.cupos_total - s.cupos_tomados) AS disponibles,
                p.nombre AS paquete_nombre, p.precio, d.nombre AS destino_nombre,
                h.etiqueta AS horario,
                v.placa AS vehiculo_placa, v.capacidad AS vehiculo_capacidad,
                cond.nombre AS conductor_nombre, cond.telefono AS conductor_telefono,
                g.nombre AS guia_nombre, g.telefono AS guia_telefono
           FROM inv_salidas s
           JOIN inv_paquetes p ON p.id = s.paquete_id
           JOIN inv_destinos d ON d.id = p.destino_id
           LEFT JOIN inv_horarios h ON h.id = s.horario_id
           LEFT JOIN inv_vehiculos v    ON v.id = s.vehiculo_id
           LEFT JOIN inv_personal  cond ON cond.id = s.conductor_id
           LEFT JOIN inv_personal  g    ON g.id = s.guia_id
          WHERE ${where.join(' AND ')}
          ORDER BY s.fecha ASC, s.id ASC
          LIMIT 500`
      ).all(...params);
      res.json(rows);
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  api.post('/inventario-salidas', requireSupervisor, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const b = req.body || {};
      if (!Number(b.paquete_id) || !b.fecha) {
        return res.status(400).json({ error: 'paquete_id y fecha son obligatorios' });
      }
      const r = await db.prepare(
        `INSERT INTO inv_salidas
           (empresa_id, paquete_id, fecha, horario_id, vehiculo_id, conductor_id, guia_id,
            cupos_total, cupos_tomados, activo)
         VALUES (?,?,?,?,?,?,?,?,0,?)
         ON DUPLICATE KEY UPDATE cupos_total=GREATEST(cupos_tomados,VALUES(cupos_total)), activo=VALUES(activo),
            vehiculo_id=VALUES(vehiculo_id), conductor_id=VALUES(conductor_id), guia_id=VALUES(guia_id)`
      ).run(empresaId, Number(b.paquete_id), b.fecha,
        b.horario_id ? Number(b.horario_id) : null,
        opcional(b.vehiculo_id), opcional(b.conductor_id), opcional(b.guia_id),
        Number(b.cupos_total || 0), b.activo ? 1 : 0);
      res.status(201).json({ id: r.lastInsertRowid });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  api.put('/inventario-salidas/:id', requireSupervisor, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const id = Number(req.params.id);
      const b = req.body || {};
      if (!id) return res.status(400).json({ error: 'id inválido' });

      // No se puede bajar el total por debajo de lo ya vendido.
      const actual = await db.prepare(
        "SELECT cupos_tomados, DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha, horario_id FROM inv_salidas WHERE id=? AND empresa_id=?"
      ).get(id, empresaId);
      if (!actual) return res.status(404).json({ error: 'No encontrado' });
      if (Number(b.cupos_total) < actual.cupos_tomados) {
        return res.status(400).json({
          error: `Ya hay ${actual.cupos_tomados} cupos vendidos: el total no puede ser menor.`,
        });
      }

      await db.prepare(
        `UPDATE inv_salidas
            SET fecha=?, horario_id=?, vehiculo_id=?, conductor_id=?, guia_id=?,
                cupos_total=GREATEST(cupos_tomados,?), activo=?
          WHERE id=? AND empresa_id=?`
      ).run(b.fecha, b.horario_id ? Number(b.horario_id) : null,
        opcional(b.vehiculo_id), opcional(b.conductor_id), opcional(b.guia_id),
        Number(b.cupos_total || 0), b.activo ? 1 : 0, id, empresaId);

      // Avisa a las reservas activas de esta salida si cambió fecha u horario.
      const cambioHorario = String(actual.fecha) !== String(b.fecha || '')
        || Number(actual.horario_id || 0) !== Number(b.horario_id || 0);
      if (cambioHorario && ctx.dispararCambioHorario) ctx.dispararCambioHorario(id).catch(() => {});

      res.json({ ok: true });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  api.delete('/inventario-salidas/:id', requireSupervisor, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const id = Number(req.params.id);
      if (!id) return res.status(400).json({ error: 'id inválido' });

      const s = await db.prepare(
        'SELECT cupos_tomados FROM inv_salidas WHERE id=? AND empresa_id=?'
      ).get(id, empresaId);
      if (!s) return res.status(404).json({ error: 'No encontrado' });
      if (s.cupos_tomados > 0) {
        return res.status(409).json({
          error: 'Esta salida ya tiene cupos vendidos. Desactívala en vez de eliminarla.',
        });
      }
      if(!(await db.prepare('DELETE FROM inv_salidas WHERE id=? AND empresa_id=? AND cupos_tomados=0 AND NOT EXISTS(SELECT 1 FROM inv_reservas WHERE salida_id=inv_salidas.id)').run(id,empresaId)).changes)return res.status(409).json({error:'Salida con reservas. Desactívala.'});
      res.json({ ok: true });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  // ====================================================================
  // Reservas: lo que descuenta cupos del inventario.
  // ====================================================================

  api.get('/inventario-reservas', requireUser, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const q = String(req.query.q || '').trim();
      const estado = String(req.query.estado || '').trim();
      // Fecha de VIAJE (s.fecha): "cuantas reservas hay para hoy/esta
      // semana/este mes de SALIDA". Distinta de cuando se hizo la reserva.
      const desde = String(req.query.desde || '').trim();
      const hasta = String(req.query.hasta || '').trim();
      // Fecha en que se REGISTRO la reserva (r.creado), para "que se
      // vendio hoy" — es el filtro que carga por defecto en el frontend.
      const creadoDesde = String(req.query.creado_desde || '').trim();
      const creadoHasta = String(req.query.creado_hasta || '').trim();

      // La busqueda va por nombre o telefono. El telefono se compara sin
      // simbolos: el cliente puede escribirlo con +51, espacios o guiones.
      const busq = [];
      const pb = [];
      if (q) {
        busq.push("(r.nombre LIKE ? OR REPLACE(REPLACE(REPLACE(r.telefono,'+',''),' ',''),'-','') LIKE ?)");
        const soloDigitos = q.replace(/\D+/g, '');
        pb.push(`%${q}%`, `%${soloDigitos || q}%`);
      }

      const where = ['r.empresa_id=?'].concat(busq);
      const params = [empresaId].concat(pb);
      if (desde) { where.push('s.fecha >= ?'); params.push(desde); }
      if (hasta) { where.push('s.fecha <= ?'); params.push(hasta); }
      if (creadoDesde) { where.push('r.creado >= ?'); params.push(`${creadoDesde} 00:00:00`); }
      if (creadoHasta) { where.push('r.creado <= ?'); params.push(`${creadoHasta} 23:59:59`); }
      // Pasajeros de UNA salida puntual — lo usa el manifiesto imprimible
      // del modulo Viajes.
      const salidaId = Number(req.query.salida_id || 0);
      if (salidaId) { where.push('r.salida_id=?'); params.push(salidaId); }

      // Los contadores ignoran el filtro de estado (asi siguen visibles
      // todos los estados aunque estes viendo uno solo), pero SI respetan
      // el rango de fechas: por eso necesitan el mismo JOIN a inv_salidas.
      const conteos = await db.prepare(
        `SELECT r.estado, COUNT(*) AS n, COALESCE(SUM(r.pasajeros),0) AS pax
           FROM inv_reservas r
           JOIN inv_salidas s ON s.id = r.salida_id
          WHERE ${where.join(' AND ')}
          GROUP BY r.estado`
      ).all(...params);

      const resumen = { pendiente: 0, confirmada: 0, cancelada: 0, total: 0, pax_vivos: 0 };
      conteos.forEach((c) => {
        resumen[c.estado] = Number(c.n);
        resumen.total += Number(c.n);
        if (c.estado !== 'cancelada') resumen.pax_vivos += Number(c.pax);
      });

      const whereFilas = where.slice();
      const paramsFilas = params.slice();
      if (['pendiente', 'confirmada', 'cancelada'].includes(estado)) {
        whereFilas.push('r.estado=?');
        paramsFilas.push(estado);
      }

      const filas = await db.prepare(
        `SELECT r.*,DATE_FORMAT(r.vence_utc-INTERVAL 5 HOUR,'%d/%m %H:%i') vence_lima, s.fecha, p.nombre AS paquete_nombre, d.nombre AS destino_nombre,
                h.etiqueta AS horario, pt.nombre AS punto_nombre
           FROM inv_reservas r
           JOIN inv_salidas s  ON s.id = r.salida_id
           JOIN inv_paquetes p ON p.id = s.paquete_id
           JOIN inv_destinos d ON d.id = p.destino_id
           LEFT JOIN inv_horarios h       ON h.id  = s.horario_id
           LEFT JOIN inv_puntos_recojo pt ON pt.id = r.punto_id
          WHERE ${whereFilas.join(' AND ')}
          ORDER BY r.id DESC
          LIMIT 300`
      ).all(...paramsFilas);

      res.json({ resumen, filas });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  api.post('/inventario-reservas', requireUser, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const b = req.body || {};
      const salidaId = Number(b.salida_id);
      try{
        const r=await db.transaction(tx=>require('./booking').book(tx,empresaId,{...b,contact:null,mid:null,demo:false,pasajeros:b.pasajeros??1}));
        res.status(201).json({id:r.reserva});
      }catch(e){if(!e.status)throw e;res.status(e.status).json({error:({duplicate:'Ya existe una reserva para el teléfono en esta salida.',capacity:'Salida no disponible o sin cupos suficientes.',validation:'Revise pasajeros, nombre y recojo.'})[e.message]||e.message})}
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  // Ficha del cliente: la reserva, lo que conto en el chat y su historial.
  api.get('/inventario-reservas/:id/ficha', requireUser, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const id = Number(req.params.id);
      if (!id) return res.status(400).json({ error: 'id inválido' });

      const reserva = await db.prepare(
        `SELECT r.*, s.fecha, s.cupos_total, s.cupos_tomados,
                p.nombre AS paquete_nombre, p.precio, p.notas AS paquete_notas,
                d.nombre AS destino_nombre, d.zona, d.region, d.duracion,
                h.etiqueta AS horario, pt.nombre AS punto_nombre,
                pt.referencia AS punto_referencia, pt.distrito AS punto_distrito
           FROM inv_reservas r
           JOIN inv_salidas s  ON s.id = r.salida_id
           JOIN inv_paquetes p ON p.id = s.paquete_id
           JOIN inv_destinos d ON d.id = p.destino_id
           LEFT JOIN inv_horarios h       ON h.id  = s.horario_id
           LEFT JOIN inv_puntos_recojo pt ON pt.id = r.punto_id
          WHERE r.id=? AND r.empresa_id=?`
      ).get(id, empresaId);
      if (!reserva) return res.status(404).json({ error: 'No encontrada' });

      // Lo que el cliente conto durante la conversacion.
      const sesion = await db.prepare(
        `SELECT * FROM inv_conversaciones
          WHERE empresa_id=? AND reserva_id=? ORDER BY id DESC LIMIT 1`
      ).get(empresaId, id);

      // Historial: se cruza por telefono normalizado, que es lo que
      // identifica a una persona (el nombre se escribe de mil formas).
      const tel = String(reserva.telefono || '').replace(/\D+/g, '');
      let historial = [];
      if (tel) {
        historial = await db.prepare(
          `SELECT r.id, r.pasajeros, r.estado, r.creado,
                  s.fecha, d.nombre AS destino_nombre
             FROM inv_reservas r
             JOIN inv_salidas s  ON s.id = r.salida_id
             JOIN inv_paquetes p ON p.id = s.paquete_id
             JOIN inv_destinos d ON d.id = p.destino_id
            WHERE r.empresa_id=?
              AND REPLACE(REPLACE(REPLACE(r.telefono,'+',''),' ',''),'-','') LIKE ?
            ORDER BY r.id DESC LIMIT 20`
        ).all(empresaId, `%${tel}%`);
      }

      const vivas = historial.filter((x) => x.estado !== 'cancelada');
      res.json({
        reserva, sesion: sesion || null, historial,
        resumen_cliente: {
          reservas: historial.length,
          vivas: vivas.length,
          pasajeros: vivas.reduce((a, x) => a + Number(x.pasajeros), 0),
          desde: historial.length ? historial[historial.length - 1].creado : null,
        },
      });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  require("./holds").register(ctx);
  // Confirmar: el agente valida el pago. No mueve cupos, porque la reserva
  // ya los tomo al crearse; solo cambia su estado comercial.
  for(const [action,status] of Object.entries({confirmar:'confirmada',pendiente:'pendiente',cancelar:'cancelada'})){
    api.post('/inventario-reservas/:id/'+action,requireSupervisor,async(req,res)=>{
      try{
        const id=guardEmpresa(req);
        const rid=Number(req.params.id);
        if(status==='cancelada')await require('./holds').release(db,id,rid,req.user?.id);
        else{
          const r=await db.prepare("SELECT * FROM inv_reservas WHERE empresa_id=? AND id=?").get(id,rid);
          if(status==='confirmada'&&r?.contact_id&&r.estado==='pendiente'){
            try{await ctx.payHold(id,r,req.user)}catch(e){return res.status(409).json({error:e.message==='expired'?'Reserva vencida':'No se pudo confirmar. Actualiza la reserva y verifica su estado.'})}
          }else await db.transaction(tx=>require('./booking').change(tx,id,rid,status));
        }
        res.json({ok:true});
      }catch(e){res.status(e.status||500).json({error:e.message})}
    });
  }

  // Reportes del chat: embudo por etapas y listas para campañas.
  // ====================================================================

  const ETAPAS = [
    [1,  'abrio',     'Abrió el chat'],
    [2,  'nombre',    'Dio su nombre'],
    [3,  'telefono',  'Dejó su teléfono'],
    [4,  'zona',      'Eligió zona'],
    [5,  'destino',   'Eligió destino'],
    [6,  'paquete',   'Eligió paquete'],
    [7,  'fecha',     'Eligió fecha'],
    [8,  'horario',   'Eligió horario'],
    [9,  'pasajeros', 'Indicó pasajeros'],
    [10, 'recojo',    'Eligió punto de recojo'],
    [11, 'datos',     'Completó sus datos'],
    [12, 'reservado', 'Confirmó la reserva'],
  ];

  // Filtros comunes de los reportes. Todo va parametrizado.
  function filtrosSesion(req, empresaId) {
    const where = ['empresa_id=?'];
    const params = [empresaId];
    const q = req.query || {};

    if (q.desde)   { where.push('creado >= ?'); params.push(`${q.desde} 00:00:00`); }
    if (q.hasta)   { where.push('creado <= ?'); params.push(`${q.hasta} 23:59:59`); }
    if (q.zona)    { where.push('zona = ?');    params.push(q.zona); }
    if (q.destino) { where.push('destino = ?'); params.push(q.destino); }
    // etapa_min: "los que llegaron al menos hasta aqui" — base de una campaña.
    if (q.etapa_min) { where.push('etapa >= ?'); params.push(Number(q.etapa_min)); }
    if (q.etapa_max) { where.push('etapa <= ?'); params.push(Number(q.etapa_max)); }
    if(q.inbox){where.push('inbox=?');params.push(String(q.inbox))}
    if(q.resultado){where.push('resultado=?');params.push(String(q.resultado))}
    if(q.prueba==='0'||q.prueba==='1'){where.push('prueba=?');params.push(Number(q.prueba))}
    if (q.completado === '1') where.push('completado = 1');
    if (q.completado === '0') where.push('completado = 0');
    if (q.con_telefono === '1') where.push("telefono <> ''");

    return { where: where.join(' AND '), params };
  }

  api.get('/inventario-reportes/embudo', requireUser, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const f = filtrosSesion(req, empresaId);

      const checks=['1','nombre_dado',"telefono<>''","zona<>''","destino<>''","paquete<>''","fecha_viaje<>''","horario<>''",'CAST(pasajeros AS UNSIGNED)>0',"punto<>''",'completos','completado'];
      const sums=checks.map((expr,i)=>'SUM('+expr+') AS e'+(i+1)).join(',');
      const counts=await db.prepare('SELECT '+sums+' FROM inv_conversaciones WHERE '+f.where).get(...f.params);
      const lost=await db.prepare("SELECT etapa,COUNT(*) n FROM inv_conversaciones WHERE "+f.where+" AND resultado='abandono' GROUP BY etapa").all(...f.params);
      const total=Number(counts.e1||0);
      const embudo=ETAPAS.map(([num,clave,titulo])=>{
        const llegaron=Number(counts['e'+num]||0);
        return {
          etapa: num, clave, titulo, llegaron,
          abandonaron:Number(lost.find(x=>Number(x.etapa)===num)?.n||0),
          pct: total ? Math.round((llegaron / total) * 1000) / 10 : 0,
        };
      });

      res.json({ total, embudo });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  api.get('/inventario-reportes/resumen', requireUser, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const f = filtrosSesion(req, empresaId);

      const kpi = await db.prepare(
        `SELECT COUNT(*) AS conversaciones,
                SUM(completado=1) AS reservas,
                SUM(telefono <> '') AS con_telefono,
                SUM(resultado='esperando') AS esperando, SUM(resultado='abandono') AS abandonos, SUM(resultado='abandono' AND prueba=0 AND baja=0 AND telefono <> '') AS recuperables
           FROM inv_conversaciones WHERE ${f.where}`
      ).get(...f.params);

      const porDestino = await db.prepare(
        `SELECT destino, COUNT(*) AS interesados, SUM(completado=1) AS reservas
           FROM inv_conversaciones
          WHERE ${f.where} AND destino <> ''
          GROUP BY destino ORDER BY interesados DESC LIMIT 20`
      ).all(...f.params);

      const porOrigen = await db.prepare(
        `SELECT referido, COUNT(*) AS n FROM inv_conversaciones
          WHERE ${f.where} AND referido <> ''
          GROUP BY referido ORDER BY n DESC LIMIT 10`
      ).all(...f.params);

      const porDia = await db.prepare(
        `SELECT DATE(creado) AS dia, COUNT(*) AS n, SUM(completado=1) AS reservas
           FROM inv_conversaciones WHERE ${f.where}
          GROUP BY DATE(creado) ORDER BY dia DESC LIMIT 30`
      ).all(...f.params);

      const c = Number(kpi.conversaciones || 0);
      res.json({
        conversaciones: c,
        reservas: Number(kpi.reservas || 0),
        con_telefono: Number(kpi.con_telefono || 0),
        recuperables: Number(kpi.recuperables || 0), esperando:Number(kpi.esperando||0),abandonos:Number(kpi.abandonos||0),
        conversion: c ? Math.round((Number(kpi.reservas || 0) / c) * 1000) / 10 : 0,
        porDestino, porOrigen, porDia,
      });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  // Lista filtrable: es el insumo de una campaña.
  api.get('/inventario-reportes/sesiones', requireUser, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const f = filtrosSesion(req, empresaId);
      const limite = Math.min(500, Number(req.query.limite || 200));

      const rows = await db.prepare(
        `SELECT id, etapa, etapa_nombre, nombre, telefono, zona, destino, paquete,
                fecha_viaje, horario, pasajeros, punto, departamento, referido,
                completado, reserva_id, creado, actualizado, resultado, prueba, baja, inbox
           FROM inv_conversaciones
          WHERE ${f.where}
          ORDER BY creado DESC
          LIMIT ${limite}`
      ).all(...f.params);
      res.json(rows);
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  // Ganancia: venta menos costo del paquete, por mes.
  api.get('/inventario-reportes/ganancias', requireUser, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const q = req.query || {};

      // Por defecto solo cuentan las confirmadas: una reserva pendiente
      // todavia no es plata en caja.
      const incluirPendientes = q.incluir_pendientes === '1';
      const estados = incluirPendientes
        ? "r.estado IN ('confirmada','pendiente')"
        : "r.estado = 'confirmada'";

      // 'viaje' = cuando se presta el servicio; 'reserva' = cuando se vendio.
      const campoFecha = (q.base === 'reserva') ? 'r.creado' : 's.fecha';

      const origin=q.prueba==='0'?'r.es_prueba=0':q.prueba==='1'?'r.es_prueba=1':'(r.es_prueba=0 OR r.carga_crm IS NOT NULL)';
      const where = ['r.empresa_id=?',origin, estados];
      const params = [empresaId];
      if (q.desde) { where.push(`${campoFecha} >= ?`); params.push(`${q.desde} 00:00:00`); }
      if (q.hasta) { where.push(`${campoFecha} <= ?`); params.push(`${q.hasta} 23:59:59`); }

      const base = `
           FROM inv_reservas r
           JOIN inv_salidas s  ON s.id = r.salida_id
           JOIN inv_paquetes p ON p.id = s.paquete_id
           JOIN inv_destinos d ON d.id = p.destino_id
          WHERE ${where.join(' AND ')}`;

      const meses = await db.prepare(
        `SELECT DATE_FORMAT(${campoFecha}, '%Y-%m') AS mes,
                COUNT(*) AS reservas,
                SUM(r.pasajeros) AS pasajeros,
                ROUND(SUM(COALESCE(r.importe_final,r.pasajeros*p.precio)), 2) AS ventas,
                ROUND(SUM(COALESCE(r.costo_total,r.pasajeros*p.costo)), 2)  AS costos,
                ROUND(SUM(COALESCE(r.importe_final,r.pasajeros*p.precio)-COALESCE(r.costo_total,r.pasajeros*p.costo)), 2) AS ganancia
           ${base}
          GROUP BY mes ORDER BY mes DESC LIMIT 24`
      ).all(...params);

      const porDestino = await db.prepare(
        `SELECT d.nombre AS destino,
                COUNT(*) AS reservas,
                SUM(r.pasajeros) AS pasajeros,
                ROUND(SUM(COALESCE(r.importe_final,r.pasajeros*p.precio)), 2) AS ventas,
                ROUND(SUM(COALESCE(r.importe_final,r.pasajeros*p.precio)-COALESCE(r.costo_total,r.pasajeros*p.costo)), 2) AS ganancia
           ${base}
          GROUP BY d.nombre ORDER BY ganancia DESC LIMIT 20`
      ).all(...params);

      const tot = await db.prepare(
        `SELECT COUNT(*) AS reservas, COALESCE(SUM(r.pasajeros),0) AS pasajeros,
                ROUND(COALESCE(SUM(COALESCE(r.importe_final,r.pasajeros*p.precio)),0), 2) AS ventas,
                ROUND(COALESCE(SUM(COALESCE(r.costo_total,r.pasajeros*p.costo)),0), 2)  AS costos,
                ROUND(COALESCE(SUM(COALESCE(r.importe_final,r.pasajeros*p.precio)-COALESCE(r.costo_total,r.pasajeros*p.costo)),0), 2) AS ganancia
           ${base}`
      ).get(...params);

      // Lo pendiente se informa aparte: es plata comprometida, no cobrada.
      const pend = await db.prepare(
        `SELECT COUNT(*) AS reservas,
                ROUND(COALESCE(SUM(COALESCE(r.importe_final,r.pasajeros*p.precio)),0), 2) AS ventas,
                ROUND(COALESCE(SUM(COALESCE(r.importe_final,r.pasajeros*p.precio)-COALESCE(r.costo_total,r.pasajeros*p.costo)),0), 2) AS ganancia
           FROM inv_reservas r
           JOIN inv_salidas s  ON s.id = r.salida_id
           JOIN inv_paquetes p ON p.id = s.paquete_id
          WHERE r.empresa_id=? AND ${origin} AND r.estado='pendiente'`
      ).get(empresaId);

      // Paquetes sin costo cargado: su "ganancia" seria el precio entero.
      const sinCosto = await db.prepare(
        "SELECT COUNT(*) AS n FROM inv_paquetes WHERE empresa_id=? AND activo=1 AND costo = 0"
      ).get(empresaId);

      const v = Number(tot.ventas || 0);
      res.json({
        total: {
          ...tot,
          margen: v ? Math.round((Number(tot.ganancia) / v) * 1000) / 10 : 0,
        },
        meses, porDestino,
        pendiente: pend,
        sin_costo: Number(sinCosto.n || 0),
        base: (q.base === 'reserva') ? 'reserva' : 'viaje',
        incluye_pendientes: incluirPendientes,
      });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  // ====================================================================
  // Clientes 360 y fidelizacion.
  //
  // No hay tabla de clientes: el cliente ES su telefono. Se arma sumando
  // sus reservas confirmadas. Quien pregunto por el chat y nunca compro
  // tambien aparece, como 'interesado': para una promocion vale tanto
  // como el que ya viajo.
  // ====================================================================

  // Dias desde el ultimo viaje que separan un segmento del siguiente.
  const CORTE_ACTIVO = 60;
  const CORTE_FRIO = 120;

  function segmentoDe(dias) {
    if (dias == null) return 'interesado';
    if (dias <= CORTE_ACTIVO) return 'activo';
    if (dias <= CORTE_FRIO) return 'enfriandose';
    return 'dormido';
  }

  api.get('/inventario-clientes', requireUser, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const q = String(req.query.q || '').trim();
      const segmento = String(req.query.segmento || '').trim();
      const minViajes = Number(req.query.min_viajes || 0);
      const destinoId = Number(req.query.destino_id || 0);
      const etapaMin = Number(req.query.etapa_min || 0);
      const etapaMax = Number(req.query.etapa_max || 0);
      // Checklist de etapas exactas (ej. "3,7,9"): distinto de etapa_min/max,
      // que son un rango continuo. Se usa en la pestaña Clientes.
      const etapas = String(req.query.etapas || '').split(',').map(Number).filter(Boolean);
      const desde = String(req.query.desde || '').trim();
      const hasta = String(req.query.hasta || '').trim();

      const filtroDestino = destinoId ? 'AND p.destino_id=?' : '';
      const pQuien = destinoId ? [empresaId, destinoId] : [empresaId];

      // Quien compro llego hasta el final del embudo (etapa 12, ver ETAPAS).
      const compradores = await db.prepare(
        `SELECT r.telefono,
                SUBSTRING_INDEX(GROUP_CONCAT(r.nombre ORDER BY r.creado DESC), ',', 1) AS nombre,
                COUNT(*) AS viajes,
                SUM(r.pasajeros) AS pasajeros,
                ROUND(SUM(COALESCE(r.importe_final,r.pasajeros*p.precio)), 2) AS gastado,
                ROUND(SUM(COALESCE(r.importe_final,r.pasajeros*p.precio)-COALESCE(r.costo_total,r.pasajeros*p.costo)), 2) AS margen,
                DATE_FORMAT(MIN(s.fecha), '%Y-%m-%d') AS primer_viaje,
                DATE_FORMAT(MAX(s.fecha), '%Y-%m-%d') AS ultimo_viaje,
                DATEDIFF(CURDATE(), MAX(s.fecha)) AS dias_sin_viajar,
                GROUP_CONCAT(DISTINCT d.nombre ORDER BY d.nombre SEPARATOR ' · ') AS destinos,
                12 AS etapa,
                DATE_FORMAT(MAX(r.creado), '%Y-%m-%d') AS ultima_actividad
           FROM inv_reservas r
           JOIN inv_salidas s  ON s.id = r.salida_id
           JOIN inv_paquetes p ON p.id = s.paquete_id
           JOIN inv_destinos d ON d.id = p.destino_id
          WHERE r.empresa_id=? AND (r.es_prueba=0 OR r.carga_crm IS NOT NULL) AND r.estado='confirmada' ${filtroDestino}
          GROUP BY r.telefono`
      ).all(...pQuien);

      // Los que preguntaron y no compraron: solo si no filtramos por destino
      // comprado, porque por definicion no compraron ninguno.
      // Ya NO exige telefono: quien abrio el chat o dio su nombre y se fue
      // tambien cuenta como cliente interesado, aunque todavia no se le
      // pueda escribir por WhatsApp. El agrupamiento es por telefono SOLO
      // cuando existe (para unificar historial de quien si lo dejo); sin
      // telefono cada sesion queda como su propia fila — agruparlas todas
      // por '' las hubiera mezclado en un solo cliente fantasma.
      let interesados = [];
      if (!destinoId) {
        interesados = await db.prepare(
          `SELECT cs.telefono,
                  SUBSTRING_INDEX(GROUP_CONCAT(cs.nombre ORDER BY cs.actualizado DESC), ',', 1) AS nombre,
                  0 AS viajes, 0 AS pasajeros, 0 AS gastado, 0 AS margen,
                  NULL AS primer_viaje, NULL AS ultimo_viaje, NULL AS dias_sin_viajar,
                  SUBSTRING_INDEX(GROUP_CONCAT(cs.destino ORDER BY cs.actualizado DESC), ',', 1) AS destinos,
                  MAX(cs.etapa) AS etapa,
                  DATE_FORMAT(MAX(cs.actualizado), '%Y-%m-%d') AS ultima_actividad
             FROM inv_conversaciones cs
            WHERE cs.empresa_id=?
              AND cs.telefono NOT IN (
                    SELECT telefono FROM inv_reservas
                     WHERE empresa_id=? AND (es_prueba=0 OR carga_crm IS NOT NULL) AND estado='confirmada')
            GROUP BY COALESCE(NULLIF(cs.telefono,''), CONCAT('sesion-', cs.id))`
        ).all(empresaId, empresaId);
      }

      let filas = compradores.concat(interesados).map((c) => Object.assign({}, c, {
        gastado: Number(c.gastado || 0),
        margen: Number(c.margen || 0),
        viajes: Number(c.viajes || 0),
        dias_sin_viajar: c.dias_sin_viajar == null ? null : Number(c.dias_sin_viajar),
        segmento: segmentoDe(c.dias_sin_viajar == null ? null : Number(c.dias_sin_viajar)),
        recurrente: Number(c.viajes || 0) > 1,
        etapa: c.etapa == null ? null : Number(c.etapa),
      }));

      const estados=await db.prepare('SELECT telefono,etapa,resultado,prueba,actualizado,inbox FROM inv_conversaciones WHERE empresa_id=? ORDER BY actualizado,id').all(empresaId);
      const porTel=new Map(estados.map(row=>[String(row.telefono),row]));
      const internos=await db.prepare("SELECT c.phone FROM contacts c JOIN `lines` l ON l.id=c.line_id JOIN ai_settings a ON a.empresa_id=l.empresa_id WHERE l.empresa_id=? AND (c.id=JSON_VALUE(a.system_prompt,'$.demoContact') OR c.phone=JSON_VALUE(a.system_prompt,'$.notify'))").all(empresaId);
      const excluir=new Set(internos.map(x=>String(x.phone)));
      for(const row of filas){
        const estado=porTel.get(String(row.telefono));
        row.inbox=estado?.inbox||'sale';
        row.resultado=estado?.resultado||'reservada';
        row.prueba=Number(estado?.prueba||excluir.has(String(row.telefono)));
        if(estado)row.etapa=Number(estado.etapa);
      }
      if(req.query.inbox)filas=filas.filter(c=>c.inbox===req.query.inbox);
      if(req.query.resultado)filas=filas.filter(c=>c.resultado===req.query.resultado);
      if (segmento) filas = filas.filter((c) => c.segmento === segmento);
      if (minViajes) filas = filas.filter((c) => c.viajes >= minViajes);
      // "Llego al menos a": igual que en Conversaciones, sirve para armar
      // campanas por punto del embudo (ej. eligio destino pero no reservo).
      if (etapaMin) filas = filas.filter((c) => Number(c.etapa || 0) >= etapaMin);
      // etapa_max: "se quedaron hasta aqui y no pasaron" — para encontrar a
      // quien nunca reservo o quedo a medio registro (12 = reservado, nunca
      // entra si etapa_max < 12).
      if (etapaMax) filas = filas.filter((c) => Number(c.etapa || 0) <= etapaMax);
      if (etapas.length) filas = filas.filter((c) => etapas.includes(Number(c.etapa || 0)));
      // Ultimo contacto: fecha de la reserva si compro, fecha del chat si no.
      if (desde) filas = filas.filter((c) => c.ultima_actividad && c.ultima_actividad >= desde);
      if (hasta) filas = filas.filter((c) => c.ultima_actividad && c.ultima_actividad <= hasta);
      if (q) {
        const d = q.replace(/\D+/g, '');
        filas = filas.filter((c) => (c.nombre || '').toLowerCase().includes(q.toLowerCase())
          || (d && String(c.telefono || '').includes(d)));
      }
      filas.sort((a, b) => b.gastado - a.gastado || b.viajes - a.viajes);

      // Quien pidio no recibir mas: se marca, no se esconde. El dato sigue
      // siendo util para el 360; lo que no puede es entrar a una difusion.
      const bajas = await db.prepare(
        'SELECT phone FROM broadcast_optouts WHERE empresa_id=?'
      ).all(empresaId);
      const sinPromos = new Set(bajas.map((b) => String(b.phone)));
      filas.forEach((c) => { c.opt_out = sinPromos.has(String(c.telefono)); });

      const resumen = { activo: 0, enfriandose: 0, dormido: 0, interesado: 0 };
      filas.forEach((c) => { resumen[c.segmento] += 1; });

      res.json({
        clientes: filas.slice(0, 1000),
        total: filas.length,
        resumen,
        cortes: { activo: CORTE_ACTIVO, frio: CORTE_FRIO },
      });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  // Convierte una seleccion de clientes en una lista de difusion de las que
  // ya sabe enviar el modulo de broadcasts. No envia nada: solo arma la lista.
  api.post('/inventario-clientes/lista', requireSupervisor, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const b = req.body || {};
      const nombre = String(b.nombre || '').trim();
      const telefonos = Array.isArray(b.telefonos) ? b.telefonos : [];
      if (!nombre) return res.status(400).json({ error: 'Ponle un nombre a la lista' });
      if (!telefonos.length) return res.status(400).json({ error: 'No hay clientes en la selección' });

      const bajas = await db.prepare(
        'SELECT phone FROM broadcast_optouts WHERE empresa_id=?'
      ).all(empresaId);
      const sinPromos = new Set(bajas.map((x) => String(x.phone)));

      const internos=await db.prepare("SELECT c.phone FROM contacts c JOIN `lines` l ON l.id=c.line_id JOIN ai_settings a ON a.empresa_id=l.empresa_id WHERE l.empresa_id=? AND (c.id=JSON_VALUE(a.system_prompt,'$.demoContact') OR c.phone=JSON_VALUE(a.system_prompt,'$.notify'))").all(empresaId);
      const norm=t=>String(t||'').replace(/[^0-9]/g,'');
      for(const x of internos)sinPromos.add(norm(x.phone));
      for(const x of bajas)sinPromos.add(norm(x.phone));
      if(b.inbox){
        const groups=await db.prepare('SELECT telefono,inbox,prueba FROM inv_conversaciones WHERE empresa_id=? ORDER BY actualizado,id').all(empresaId);
        const latest=new Map(groups.map(r=>[norm(r.telefono),r]));
        if(telefonos.some(t=>latest.get(norm(t))?.prueba||(latest.get(norm(t))?.inbox||'sale')!==b.inbox))return res.status(409).json({error:'Cambió la bandeja. Actualiza la lista.'});
      }
      if(b.resultado){
        const states=await db.prepare('SELECT telefono,resultado FROM inv_conversaciones WHERE empresa_id=? ORDER BY actualizado,id').all(empresaId);
        const latest=new Map(states.map(r=>[norm(r.telefono),r.resultado]));
        if(telefonos.some(t=>(latest.get(norm(t))||'reservada')!==b.resultado))return res.status(409).json({error:'Cambió el resultado de un contacto. Actualiza la lista.'});
      }
      const limpios = Array.from(new Set(
        telefonos.map((t) => String(t || '').replace(/\D+/g, '')).filter(Boolean)
      )).filter((t) => !t.startsWith("000000") && !sinPromos.has(t));

      if (!limpios.length) {
        return res.status(400).json({ error: 'No hay destinatarios elegibles. Se excluyen bajas, pruebas y avisos.' });
      }

      const lista = await db.prepare(
        'INSERT INTO broadcast_lists (empresa_id, name, description, created_by_user_id) VALUES (?,?,?,?)'
      ).run(empresaId, nombre, b.descripcion || 'Creada desde Clientes', req.user ? req.user.id : null);

      const listId = lista.lastInsertRowid;
      for (const tel of limpios) {
        await db.prepare('INSERT INTO broadcast_list_contacts (list_id, phone) VALUES (?,?)')
          .run(listId, tel);
      }

      if (ctx.suiteAudit) {
        await ctx.suiteAudit(req, empresaId, 'lista_difusion_creada', 'broadcast_list', listId,
          { nombre, contactos: limpios.length, excluidos: telefonos.length - limpios.length });
      }
      res.status(201).json({
        id: listId,
        agregados: limpios.length,
        excluidos: telefonos.length - limpios.length,
      });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  // Valores disponibles para los selectores de filtro.
  api.get('/inventario-reportes/filtros', requireUser, async (req, res) => {
    try {
      const empresaId = guardEmpresa(req);
      const zonas = await db.prepare(
        "SELECT DISTINCT zona FROM inv_conversaciones WHERE empresa_id=? AND zona<>'' ORDER BY zona"
      ).all(empresaId);
      const destinos = await db.prepare(
        "SELECT DISTINCT destino FROM inv_conversaciones WHERE empresa_id=? AND destino<>'' ORDER BY destino"
      ).all(empresaId);
      res.json({
        inboxes:await require('../conversaciones/inboxes').list(db,empresaId),
        zonas: zonas.map((x) => x.zona),
        destinos: destinos.map((x) => x.destino),
        etapas: ETAPAS.map(([etapa, clave, titulo]) => ({ etapa, clave, titulo })),
      });
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });

  return {};
}

module.exports = { register };
