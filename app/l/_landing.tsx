import type { Metadata } from 'next';

// Vista de landing compartida (servida por nuestra app en Railway).
// Capta fbclid/fbp/fbc + utm, dispara el Pixel, registra la visita vía
// /api/track/redirect (token de atribución) y redirige al destino de la
// landing: chat web, Telegram, portal, URL fija o WhatsApp. Mismo origen => sin CORS.

// Fichas a partir del bono ("Bono50000" -> "50.000"). Ignora bonos porcentuales.
export function fichasFromBono(bono: string | null | undefined): string | null {
  if (!bono || /%/.test(bono)) return null;
  const m = String(bono).match(/(\d{2,})/);
  return m ? Number(m[1]).toLocaleString('es-AR') : null;
}

// Metadata Open Graph de la landing (preview al compartir en WhatsApp/redes).
// NO expone el nombre de la herramienta; muestra la marca + las fichas del tier.
export function landingMetadata(o: {
  brand: string;
  fichas?: string | null;
  logoAbs?: string | null;
  url: string;
  /** Preview neutro (sin marca/fichas/foto) para crawlers de ads. */
  neutral?: boolean;
  /** Texto fijo del preview (WhatsApp). Si viene, no se arma desde las fichas. */
  previewTitle?: string | null;
  previewDescription?: string | null;
}): Metadata {
  if (o.neutral) {
    const title = 'Hola! Vas a recibir atención';
    const description = 'Completá el siguiente formulario.';
    return {
      title,
      description,
      openGraph: { title, description, url: o.url, type: 'website' },
      twitter: { card: 'summary', title, description },
      robots: { index: false, follow: false },
    };
  }
  const title = o.previewTitle || (o.fichas ? `🎁 ${o.fichas} fichas libres` : o.brand);
  const description = o.previewDescription || (o.fichas
    ? `Reclamá tus ${o.fichas} fichas gratis en ${o.brand} 🎰`
    : `Reclamá tu bono en ${o.brand} 🎰`);
  const images = o.logoAbs ? [{ url: o.logoAbs }] : undefined;
  return {
    title,
    description,
    openGraph: { title, description, url: o.url, type: 'website', siteName: o.brand, images },
    twitter: { card: images ? 'summary_large_image' : 'summary', title, description, images: o.logoAbs ? [o.logoAbs] : undefined },
    robots: { index: false, follow: false },
  };
}

export interface LandingConfig {
  tenantSlug: string; // slug del tenant (lo que espera /api/track/redirect)
  pixelId: string;
  waNumber: string; // solo dígitos
  message: string;
  brandName?: string;
  logoUrl?: string; // si está, se muestra la imagen del logo en vez del texto
  primaryColor?: string;
  headline?: string;
  subtext?: string;
  ccpp?: string | null; // código de bono por defecto de esta landing
  campaign?: string | null; // campaña por defecto
  redirectDelayMs?: number;
  /** Muestra una cuenta regresiva visible (5,4,3,2,1) en vez del spinner. Los
   *  segundos salen de redirectDelayMs (ej 5000 → arranca en 5). */
  countdown?: boolean;
  chatSlug?: string | null; // si está, redirige al chat web /chat/<slug> en vez de wa.me
  chatOrigin?: string | null; // origen del chat (ej https://chat.fichaslibres.online); vacío = relativo
  portalUrl?: string | null; // si está, redirige a un portal externo (ej Vercel del cliente) con el token en la query, en vez de wa.me/chat
  redirectUrl?: string | null; // si está, redirige TAL CUAL a esa URL (ej wa.link/jugandoconking de soporte). Sin query extra. Igual dispara Pixel + cuenta el clic.
  telegramBot?: string | null; // si está, redirige a t.me/<bot>?start=<prefix><code> (afiliados Telegram).
  telegramStartPrefix?: string | null; // prefijo del start (ej. candywin: ref_CW211_). Solo [A-Za-z0-9_].
  noCode?: boolean; // no incluir "Codigo Promocion:" en el mensaje (CRM sin webhook, no matchea)
  /** Pauta aislada (juegayahorra): copy/OG neutros, sin marca/foto. */
  neutralAds?: boolean;
  /** Si está (ej "Lead"), dispara ese evento estándar del Pixel al derivar. Para
   *  clientes SIN CRM (ej. Volve) que empujan "Cliente potencial" por el pixel. */
  leadEvent?: string | null;
}

// Piloto Meta solo paradise (chat): copy de página, no de redirect.
// El resto de tenants conserva el default histórico (pauta en vivo).
export function landingSpinnerCopy(cfg: Pick<LandingConfig, 'tenantSlug' | 'headline' | 'subtext' | 'chatSlug' | 'brandName' | 'telegramBot' | 'neutralAds'>): {
  headline: string;
  subtext: string;
} {
  if (cfg.neutralAds && cfg.chatSlug) {
    return {
      headline: cfg.headline || 'Hola! Vas a recibir atención, completá el siguiente formulario.',
      subtext: cfg.subtext || '',
    };
  }
  if (cfg.telegramBot) {
    return {
      headline: cfg.headline || 'Verificando tu acceso…',
      subtext: cfg.subtext || 'Te redirigimos a Telegram en un instante.',
    };
  }
  if (cfg.chatSlug) {
    return {
      headline: cfg.headline || 'Un segundo…',
      subtext: cfg.subtext || (cfg.brandName ? `Te estamos conectando con ${cfg.brandName}` : 'Te estamos conectando con el chat.'),
    };
  }
  return {
    headline: cfg.headline || 'Verificando tu acceso…',
    subtext: cfg.subtext || 'Te redirigimos a WhatsApp en un instante.',
  };
}

export function LandingView(cfg: LandingConfig) {
  const accent = cfg.primaryColor || '#25d366';
  const brand = cfg.brandName || 'Acceso';
  const showBrand = !cfg.neutralAds && (!!cfg.logoUrl || !!cfg.brandName);
  const { headline, subtext } = landingSpinnerCopy(cfg);
  const delay = cfg.redirectDelayMs ?? 1500;

  const pixelScript = cfg.pixelId
    ? `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init','${cfg.pixelId}');fbq('track','PageView');`
    : '';

  const client = {
    slug: cfg.tenantSlug,
    waNumber: cfg.waNumber,
    defaultMessage: cfg.message,
    ccpp: cfg.ccpp ?? null,
    campaign: cfg.campaign ?? null,
    chatSlug: cfg.chatSlug ?? null,
    chatOrigin: cfg.chatOrigin ?? '',
    portalUrl: cfg.portalUrl ?? null,
    redirectUrl: cfg.redirectUrl ?? null,
    telegramBot: cfg.telegramBot ?? null,
    telegramStartPrefix: (cfg.telegramStartPrefix ?? '').replace(/[^A-Za-z0-9_]/g, ''),
    noCode: cfg.noCode ?? false,
    leadEvent: (cfg.leadEvent ?? '').replace(/[^A-Za-z0-9_]/g, '') || null,
    redirectDelayMs: delay,
    countdown: cfg.countdown ?? false,
    // Si el mensaje configurado trae {fichas} o {bono}, se usa como plantilla.
    messageTpl: cfg.message && cfg.message.indexOf('{') !== -1 ? cfg.message : null,
  };

  const logic = `
(function(){
  var C = ${JSON.stringify(client)};
  // Cuenta regresiva visible: arranca en ceil(delay/1000) y baja 1 por segundo.
  // Es puramente visual; el redirect real lo maneja go()/fallback más abajo.
  if(C.countdown){
    var cn=Math.max(1,Math.ceil(C.redirectDelayMs/1000));
    var cel=document.getElementById('ll-count');
    if(cel){
      cel.textContent=String(cn);
      var civ=setInterval(function(){
        cn--;
        if(cn<=0){ cn=0; clearInterval(civ); }
        cel.textContent=String(cn);
      },1000);
    }
  }
  function p(n){return new URLSearchParams(location.search).get(n);}
  function c(n){var m=document.cookie.match('(^|;)\\\\s*'+n+'\\\\s*=\\\\s*([^;]+)');return m?m.pop():null;}
  var fbclid=p('fbclid');
  // El _fbp lo setea fbevents.js de forma ASÍNCRONA tras cargar el Pixel; si lo
  // leemos al instante suele venir vacío. Por eso construimos el payload recién
  // al momento de enviar (ver waitFbp más abajo), leyendo la cookie fresca.
  function buildPayload(){
    var fbp=c('_fbp');
    var fbc=c('_fbc')||(fbclid?('fb.1.'+Date.now()+'.'+fbclid):null);
    return {
      slug:C.slug,
      campaign:p('campaign')||C.campaign,
      ccpp:p('CCPP')||p('ccpp')||C.ccpp,
      noCode:C.noCode,
      telegram:!!C.telegramBot,
      utmSource:p('utm_source'),
      utmCampaign:p('utm_campaign'),
      utmContent:p('utm_content'),
      namead:p('namead'),
      fbp:fbp, fbc:fbc, fbclid:fbclid,
      eventSourceUrl:location.href
    };
  }
  // Cantidad de fichas a partir del bono (ej "Bono50000" -> "50.000"). Ignora
  // bonos porcentuales (ej "Bono10%") u otros sin fichas.
  function fichasFrom(bono){
    if(!bono || /%/.test(bono)) return null;
    var m = String(bono).match(/(\\d{2,})/);
    if(!m) return null;
    return Number(m[1]).toLocaleString('es-AR');
  }
  function buildText(d){
    var bono = d && d.bono;
    var fichas = fichasFrom(bono);
    // Template configurable: {fichas} y {bono}. Si no hay template, arma el default.
    if (C.messageTpl) {
      return C.messageTpl.replace('{fichas}', fichas||'').replace('{bono}', bono||'');
    }
    // Sin número en el copy: el monto real del bono lo comunica el CRM en el
    // welcome según el tier (ccpp de la lista IVJ). Antes se inyectaba <N> fichas
    // desde el bono de la landing, que quedaba desalineado al reenviar el link o
    // si el teléfono no coincidía con el segmento (R1 MSG-CRM-TOB-20261016-1).
    ${cfg.chatSlug ? '' : "if (fichas) return 'Hola, quiero mi bono de fichas libres 🎁';"}
    return C.defaultMessage;
  }
  function go(d){
    var code = d && d.code;
    // Evento estándar del Pixel al derivar (ej "Lead" / Cliente potencial). Si el
    // server ya mandó el mismo evento por CAPI, usa su eventID para deduplicar.
    if(C.leadEvent && window.fbq){try{var lid=d&&d.leadEventId;fbq('track',C.leadEvent,{},lid?{eventID:lid}:undefined);}catch(e){}}
    // Destino TELEGRAM (afiliados): redirige al bot con el code como sub-id
    // (?start=<code>). El bot es caja negra; la conversión vuelve por webhook.
    if(C.telegramBot){
      var bot=String(C.telegramBot).replace(/^@/,'');
      var start=(C.telegramStartPrefix||'')+(code||'');
      window.location.href='https://t.me/'+bot+'?start='+encodeURIComponent(start);
      return;
    }
    // Destino REDIRECT DIRECTO (ej soporte wa.link/jugandoconking): redirige tal
    // cual a la URL configurada, sin query extra. El Pixel ya disparó y el clic
    // quedó contado en track/redirect. Ideal para soporte sin CRM/rotación.
    if(C.redirectUrl){
      window.location.href=C.redirectUrl;
      return;
    }
    // Destino PORTAL EXTERNO (ej Vercel del cliente): redirige al portal con el
    // token + campaña + ccpp en la query. El portal lo inyecta en su livechat de
    // Kommo (primer mensaje) para que el webhook matchee la atribución.
    if(C.portalUrl){
      var pcamp=p('campaign')||C.campaign||'';
      var pcc=p('CCPP')||p('ccpp')||C.ccpp||'';
      var sep=C.portalUrl.indexOf('?')===-1?'?':'&';
      var pu=C.portalUrl+sep+'code='+encodeURIComponent(code||'')+'&campaign='+encodeURIComponent(pcamp)+'&ccpp='+encodeURIComponent(pcc);
      window.location.href=pu;
      return;
    }
    // Destino CHAT WEB. Si chatOrigin está vacío (piloto paradise) = same-origin.
    if(C.chatSlug){
      var camp=p('campaign')||C.campaign||'';
      var cc=p('CCPP')||p('ccpp')||C.ccpp||'';
      var base=C.chatOrigin||'';
      var u=base+'/chat/'+C.chatSlug+'?token='+encodeURIComponent(code||'')+'&campaign='+encodeURIComponent(camp)+'&ccpp='+encodeURIComponent(cc);
      if(base) window.location.href=u; else window.location.replace(u);
      return;
    }
    // Sin número asignado (ni fijo ni por rotación): NO redirigimos.
    if(!C.waNumber){
      var sp=document.getElementById('ll-spin'); if(sp) sp.style.display='none';
      var hd=document.getElementById('ll-headline'); if(hd) hd.textContent='No disponible por el momento';
      var st=document.getElementById('ll-subtext'); if(st) st.textContent='Volvé a intentar más tarde.';
      return;
    }
    // noCode: sin CRM/webhook detrás no hay forma de matchear el token, así que
    // no lo metemos en el mensaje (igual seguimos contando el clic/redirect).
    var msg = (code && !C.noCode ? ('Codigo Promocion: '+code+'. ') : '') + buildText(d);
    var wa='https://wa.me/'+C.waNumber+'?text='+encodeURIComponent(msg);
    window.location.href=wa;
  }
  var done=false;
  var pending=null;
  var fallback=setTimeout(function(){ if(!done){done=true; go(null);} }, C.redirectDelayMs+2000);
  var cta=document.getElementById('ll-cta');
  if(cta) cta.addEventListener('click', function(e){
    e.preventDefault();
    if(done) return;
    if(pending){ done=true; clearTimeout(fallback); go(pending); }
  });
  function send(){
    fetch('/api/track/redirect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(buildPayload())})
      .then(function(r){return r.json();})
      .then(function(d){ pending=d; if(!done){done=true; clearTimeout(fallback); setTimeout(function(){go(d);}, C.redirectDelayMs);} })
      .catch(function(){ if(!done){done=true; clearTimeout(fallback); go(null);} });
  }
  // Esperamos a que el Pixel setee _fbp (hasta ~1s) para capturarlo; si no llega,
  // enviamos igual (fbc/fbclid ya alcanzan para atribuir). Dentro del presupuesto
  // del fallback (redirectDelayMs+2000).
  var waited=0;
  (function waitFbp(){
    if(c('_fbp')||waited>=1000){ send(); return; }
    waited+=150; setTimeout(waitFbp,150);
  })();
})();`;

  return (
    <main style={{ height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', textAlign: 'center', padding: '1rem', background: '#0a0d12', color: '#e6edf3' }}>
      {showBrand ? (
      <div
        dangerouslySetInnerHTML={{
          __html: cfg.logoUrl
            ? `<img src="${cfg.logoUrl}" alt="${brand}" style="max-width:280px;max-height:150px;object-fit:contain" onerror="this.style.display='none';this.nextElementSibling.style.display='block'"/><div style="display:none;font-weight:800;font-size:1.3rem;letter-spacing:-0.02em;color:${accent}">${brand}</div>`
            : `<div style="font-weight:800;font-size:1.3rem;letter-spacing:-0.02em;color:${accent}">${brand}</div>`,
        }}
      />
      ) : null}
      {cfg.countdown ? (
        <div
          id="ll-count"
          style={{ fontSize: '4.5rem', lineHeight: 1, fontWeight: 800, color: accent, fontVariantNumeric: 'tabular-nums', minWidth: '1.2em' }}
        >
          {Math.max(1, Math.ceil(delay / 1000))}
        </div>
      ) : (
        <div id="ll-spin" style={{ width: 42, height: 42, border: '4px solid #2a2f36', borderTopColor: accent, borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
      )}
      <p id="ll-headline" style={{ margin: 0, color: accent, fontWeight: 700 }}>{headline}</p>
      <p id="ll-subtext" style={{ color: '#8a93a0', fontSize: '.9rem', margin: 0, maxWidth: 360 }}>{subtext}</p>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      {pixelScript ? <script dangerouslySetInnerHTML={{ __html: pixelScript }} /> : null}
      <script dangerouslySetInnerHTML={{ __html: logic }} />
    </main>
  );
}
