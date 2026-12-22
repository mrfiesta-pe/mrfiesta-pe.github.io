import { db as _supabase } from './services/supabase.js';
import { APPS_SCRIPT_URL } from './core/config.js';

const parametros = new URLSearchParams(location.search);
const slugGaleria = parametros.get('galeria');
const aulaTurquesa = parametros.get('aula') === 'turquesa';
const tokenAula = aulaTurquesa ? location.hash.slice(1) : '';
let enviandoAula = false;
let seleccionAulaPendiente = false;
let seleccionAulaBase = [];
let descargaAula = '';
let galeriaUuid='', folderIdDrive='', subfolderIdDrive='', limiteMaximo=100, conMarcaAgua=true, galeriaAprobada=false;
let fotosSeleccionadas=[], fotosYaRegistradas=new Set(), seleccionYaEnviada=false, fotos=[], indiceLightbox=0;
let temporizadorAutoguardado=null, guardadoEnCurso=false, versionSeleccion=0;

const $=s=>document.querySelector(s);

function toast(message,type='info'){
    const el=document.createElement('div');
    el.className='toast';
    el.textContent=message;
    $('#toast-stack').append(el);
    setTimeout(()=>el.remove(),3800);
}

function escapeHtml(v){
    const d=document.createElement('div');
    d.textContent=v;
    return d.innerHTML;
}

function actualizarContadorUI(){
    const count=fotosSeleccionadas.length, faltan=Math.max(0,limiteMaximo-count);
    $('#contador-favoritas').textContent=`${count} / ${limiteMaximo} seleccionadas`;
    $('#barra-progreso').style.width=`${Math.min(100,count/limiteMaximo*100)}%`;
    $('#estado-contador').textContent=galeriaAprobada?'Selección aprobada':faltan?`Aún puedes elegir ${faltan}`:'Límite cubierto';
    if(aulaTurquesa){
        const boton=$('#btn-enviar');
        boton.disabled=seleccionYaEnviada||enviandoAula||count!==limiteMaximo;
        $('#estado-contador').textContent=seleccionYaEnviada?'Confirmada para imprimir':faltan?`Faltan ${faltan} para imprimir`:'Lista para confirmar';
    }
}

function claveBorrador(){
    return `mrfiesta:seleccion:${galeriaUuid}`;
}

function programarAutoguardado(){
    if(!galeriaUuid||galeriaAprobada)return;
    versionSeleccion++;
    localStorage.setItem(claveBorrador(),JSON.stringify(fotosSeleccionadas));
    clearTimeout(temporizadorAutoguardado);
    temporizadorAutoguardado=setTimeout(guardarBorradorEnSupabase,450);
}

async function guardarBorradorEnSupabase(){
    if(guardadoEnCurso||!galeriaUuid)return;
    guardadoEnCurso=true;
    const versionActual=versionSeleccion,ids=[...fotosSeleccionadas];
    try{
        const {error:borradoError}=await _supabase.from('selecciones').delete().eq('galeria_id',galeriaUuid);
        if(borradoError)throw borradoError;
        if(ids.length){
            const {error:insertError}=await _supabase.from('selecciones').insert(ids.map(foto_id=>({galeria_id:galeriaUuid,foto_id})));
            if(insertError)throw insertError;
        }
    }catch(error){
        console.error('No se pudo autoguardar la selección:',error);
        toast('No se pudo guardar el cambio. Se reintentará.');
        if(versionActual===versionSeleccion)temporizadorAutoguardado=setTimeout(guardarBorradorEnSupabase,2500);
    }finally{
        guardadoEnCurso=false;
        if(versionActual!==versionSeleccion)temporizadorAutoguardado=setTimeout(guardarBorradorEnSupabase,0);
    }
}

function esPrevisualizacionProtegida(elemento){
    return !galeriaAprobada&&Boolean(elemento?.closest?.('.photo-card, #modal-lightbox'));
}

document.addEventListener('contextmenu',evento=>{if(esPrevisualizacionProtegida(evento.target))evento.preventDefault()});
document.addEventListener('dragstart',evento=>{if(esPrevisualizacionProtegida(evento.target))evento.preventDefault()});
document.addEventListener('copy',evento=>{if(esPrevisualizacionProtegida(document.activeElement)||esPrevisualizacionProtegida(evento.target))evento.preventDefault()});
document.addEventListener('keydown',evento=>{
    if(galeriaAprobada)return;
    const tecla=evento.key.toLowerCase(),atajo=evento.ctrlKey||evento.metaKey;
    if(atajo&&(tecla==='s'||tecla==='u'||tecla==='p')){
        evento.preventDefault();
        toast('Las fotografías estarán disponibles al aprobar la selección.');
    }
});

document.head.insertAdjacentHTML('beforeend','<style>.photo-card img,#img-lightbox{-webkit-user-drag:none;user-select:none;-webkit-user-select:none}.photo-card{user-select:none;-webkit-user-select:none}</style>');

function observadorImagenes(){
    const io=new IntersectionObserver(entries=>entries.forEach(e=>{
        if(!e.isIntersecting)return;
        const img=e.target;
        img.addEventListener('load',()=>img.closest('.photo-card').classList.add('is-visible'),{once:true});
        img.src=img.dataset.src;
        delete img.dataset.src;
        io.unobserve(img);
    }),{rootMargin:'400px'});
    document.querySelectorAll('img[data-src]').forEach(i=>io.observe(i));
}

function renderizarFotos(lista){
    const grid=$('#grid-fotos');
    grid.innerHTML='';
    lista.forEach((foto,index)=>{
        const selected=fotosSeleccionadas.includes(foto.id), card=document.createElement('article');
        card.className=`photo-card ${selected?'is-selected':''}`;
        card.dataset.id=foto.id;
        const origen=aulaTurquesa?'loading="eager" hidden':`loading="lazy" data-src="${foto.url}"`;
        card.innerHTML=`<img ${origen} alt="Fotografía ${index+1}"><div class="photo-overlay"></div>${conMarcaAgua?'<div class="watermark">MR. FIESTA</div>':''}<button class="favorite" aria-label="${selected?'Quitar de':'Añadir a'} favoritos"><i data-lucide="heart" size="18"></i></button>`;
        card.querySelector('img').addEventListener('click',()=>abrirLightbox(index));
        const favorito=card.querySelector('.favorite');
        favorito.addEventListener('click',event=>{
            event.stopPropagation();
            alternarSeleccion(foto.id,card);
        });
        if(aulaTurquesa){
            card.classList.add('is-visible');
            favorito.disabled=true;
            const espera=document.createElement('button');
            espera.type='button';
            espera.className='estado-foto';
            espera.dataset.vistaPendiente='';
            espera.disabled=true;
            espera.textContent='Cargando foto…';
            espera.addEventListener('click',()=>cargarLoteAula([foto],true));
            card.append(espera);
        }
        grid.append(card);
        if(aulaTurquesa&&foto.url)mostrarFotoAula(foto,card);
    });
    lucide.createIcons();
    if(!aulaTurquesa)observadorImagenes();
}

function alternarSeleccion(idFoto,card){
    if(aulaTurquesa&&(enviandoAula||seleccionYaEnviada||seleccionAulaPendiente))return;
    if(aulaTurquesa&&seleccionAulaBase.includes(idFoto)){
        toast('Esta foto ya estaba confirmada. Puedes agregar más hasta completar el cupo.');
        return;
    }
    if(galeriaAprobada){
        toast('Esta galería ya fue aprobada.');
        return;
    }
    const index=fotosSeleccionadas.indexOf(idFoto);
    if(index>-1){
        fotosSeleccionadas.splice(index,1);
        card.classList.remove('is-selected');
    }else{
        if(fotosSeleccionadas.length>=limiteMaximo){
            toast(`El límite es de ${limiteMaximo} fotografías.`);
            return;
        }
        fotosSeleccionadas.push(idFoto);
        card.classList.add('is-selected');
    }
    actualizarContadorUI();
    actualizarFavoritoLightbox();
    programarAutoguardado();
}

function abrirLightbox(index){
    const foto=fotos[index];
    const origen=aulaTurquesa?foto.vistaVisible:foto.url;
    if(!origen)return;
    indiceLightbox=index;
    const img=$('#img-lightbox');
    img.src=origen;
    img.style.transform='scale(1)';
    $('#modal-lightbox').classList.add('open');
    document.body.style.overflow='hidden';
    const siguiente=fotos[index+1];
    const proxima=aulaTurquesa?siguiente?.vistaVisible:siguiente?.url;
    if(proxima)new Image().src=proxima;
    actualizarFavoritoLightbox();
}

function cerrarLightbox(){
    $('#modal-lightbox').classList.remove('open');
    document.body.style.overflow='';
}

function moverLightbox(delta){
    if(!fotos.length)return;
    for(let paso=1;paso<fotos.length;paso++){
        const indice=(indiceLightbox+paso*delta+fotos.length)%fotos.length;
        if(aulaTurquesa?fotos[indice].vistaVisible:fotos[indice].url){abrirLightbox(indice);return;}
    }
}

function actualizarFavoritoLightbox(){
    const selected=fotos[indiceLightbox]&&fotosSeleccionadas.includes(fotos[indiceLightbox].id);
    $('#favorito-lightbox').setAttribute('aria-label',selected?'Quitar de favoritos':'Añadir a favoritos');
    $('#favorito-lightbox').style.background=selected?'#fff':'rgba(255,255,255,.12)';
    $('#favorito-lightbox').style.color=selected?'#111':'#fff';
}

async function inicializarGaleria(){
    if(!slugGaleria){
        mostrarError('Este enlace de galería no es válido.');
        return;
    }
    const {data:galeriaData,error:galeriaError}=await _supabase.from('galerias').select('*').eq('slug',slugGaleria).single();
    if(galeriaError||!galeriaData){
        mostrarError('Esta galería no está disponible.');
        return;
    }
    $('#titulo-evento').textContent=galeriaData.client_name;
    document.title=`${galeriaData.client_name} · Mr. Fiesta`;
    folderIdDrive=galeriaData.folder_id;
    subfolderIdDrive=galeriaData.subfolder_id||'';
    galeriaUuid=galeriaData.id;
    limiteMaximo=parseInt(galeriaData.limite_fotos)||100;
    conMarcaAgua=galeriaData.con_marca_agua!==false;
    galeriaAprobada=galeriaData.aprobado===true;
    seleccionYaEnviada=Boolean(subfolderIdDrive);

    const {data:seleccionesPrevias}=await _supabase.from('selecciones').select('foto_id').eq('galeria_id',galeriaUuid);
    if(seleccionesPrevias?.length){
        fotosYaRegistradas=new Set(seleccionesPrevias.map(x=>x.foto_id));
        fotosSeleccionadas=[...fotosYaRegistradas];
    }
    actualizarContadorUI();

    try{
        const res=await fetch(`${APPS_SCRIPT_URL}?action=obtenerFotos&folderId=${encodeURIComponent(folderIdDrive)}`);
        const resultado=await res.json();
        if(!resultado.success||!resultado.fotos?.length){
            $('#grid-fotos').innerHTML='<div class="empty">Aún no hay fotografías para mostrar.</div>';
            return;
        }
        fotos=resultado.fotos;
        // El endpoint de fotos de Drive no devuelve nombres: respetar la portada elegida para esta galería.
        const portadaElegida=slugGaleria==='eliza-85-anos'
            ? fotos.find(f=>f.id==='1hPehuFK4dm8H4Ja1rWhbnWh-P0LkWQRq')
            : undefined;
        const portada=portadaElegida||fotos.find(f=>f.name?.toUpperCase().startsWith('PORTADA_'))||fotos[0];
        $('#hero-media').style.backgroundImage=`url("${portada.url}")`;
        renderizarFotos(fotos);
        actualizarEstadoFinal();
    }catch(e){
        console.error(e);
        mostrarError('No fue posible cargar las fotografías. Inténtalo nuevamente.');
    }
}

async function solicitarAula(action, datos={}){
    const respuesta=await fetch(APPS_SCRIPT_URL,{
        method:'POST',
        referrerPolicy:'no-referrer',
        headers:{'Content-Type':'text/plain;charset=utf-8'},
        body:JSON.stringify({action,token:tokenAula,...datos})
    });
    if(!respuesta.ok)throw new Error('No se pudo conectar con la galería.');
    return respuesta.json();
}

function mostrarPortadaAula(){
    const portada=fotos.find(foto=>foto.vistaVisible);
    if(portada)$('#hero-media').style.backgroundImage=`url("${portada.vistaVisible}")`;
}

function origenFotoAula(foto){
    if(foto.vistaDatos===foto.url)return foto.vistaObjeto;
    if(foto.vistaObjeto?.startsWith('blob:'))URL.revokeObjectURL(foto.vistaObjeto);
    foto.vistaDatos=foto.url;
    foto.vistaObjeto=foto.url;
    const partes=/^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(foto.url);
    if(!partes)return foto.vistaObjeto;
    try{
        const bytes=Uint8Array.from(atob(partes[2]),caracter=>caracter.charCodeAt(0));
        foto.vistaObjeto=URL.createObjectURL(new Blob([bytes],{type:partes[1]}));
    }catch(_){/* Si el navegador no admite Blob, usa la misma miniatura directamente. */}
    return foto.vistaObjeto;
}

function mostrarFotoAula(foto,tarjeta){
    const imagen=tarjeta.querySelector('img');
    const boton=tarjeta.querySelector('[data-vista-pendiente]');
    const favorito=tarjeta.querySelector('.favorite');
    let origen=origenFotoAula(foto);
    imagen.onload=()=>{
        foto.vistaVisible=origen;
        imagen.hidden=false;
        favorito.disabled=false;
        boton?.remove();
        mostrarPortadaAula();
    };
    imagen.onerror=()=>{
        if(origen!==foto.url){
            origen=foto.url;
            imagen.src=origen;
            return;
        }
        foto.vistaVisible='';
        imagen.hidden=true;
        favorito.disabled=true;
        if(boton){boton.disabled=false;boton.textContent='Reintentar foto';}
    };
    imagen.src=origen;
}

async function cargarLoteAula(lote,reintento=false){
    for(const foto of lote){
        const boton=$(`.photo-card[data-id="${foto.id}"] [data-vista-pendiente]`);
        if(boton){boton.disabled=true;boton.textContent='Cargando foto…';}
    }
    let vistas=[];
    try{
        const resultado=reintento
            ?await solicitarAula('verAulaTurquesa')
            :await solicitarAula('miniaturasAulaTurquesa',{ids:lote.map(foto=>foto.id)});
        if(resultado.success)vistas=resultado.fotos;
    }catch(_){/* Las miniaturas de este lote se pueden reintentar. */}
    for(const foto of lote){
        const url=vistas.find(vista=>vista.id===foto.id)?.url;
        const tarjeta=$(`.photo-card[data-id="${foto.id}"]`);
        const boton=tarjeta?.querySelector('[data-vista-pendiente]');
        if(!url){
            if(boton){boton.disabled=false;boton.textContent='Reintentar foto';}
            continue;
        }
        foto.url=url;
        if(tarjeta)mostrarFotoAula(foto,tarjeta);
    }
}

async function cargarPendientesAula(){
    const pendientes=fotos.filter(foto=>!foto.url);
    const lotes=[];
    for(let i=0;i<pendientes.length;i+=4)lotes.push(pendientes.slice(i,i+4));
    async function cargar(){
        let lote;
        while((lote=lotes.shift()))await cargarLoteAula(lote);
    }
    await Promise.all([cargar(),cargar()]);
    const faltantes=pendientes.filter(foto=>!foto.url);
    if(faltantes.length)await cargarLoteAula(faltantes,true);
}

function mostrarEstadoAula(){
    const descarga=$('#enlace-descarga');
    $('#btn-enviar').textContent=seleccionYaEnviada?'Selección confirmada':`Confirmar ${limiteMaximo} fotos`;
    $('#btn-enviar').hidden=Boolean(descargaAula);
    if(descargaAula){
        descarga.href=descargaAula;
        descarga.classList.add('show');
    }else{
        descarga.removeAttribute('href');
        descarga.classList.remove('show');
    }
    $('#texto-instruccion').textContent=descargaAula?'Tu selección fue aprobada. Puedes descargar tus fotos originales.'
        :seleccionYaEnviada?`Tus ${limiteMaximo} fotos quedaron confirmadas para imprimir.`
        :`Marca tus fotos favoritas hasta completar ${limiteMaximo} y confirma la selección.`;
    $('#estado-hero').textContent=seleccionYaEnviada?'Selección confirmada':`Selecciona ${limiteMaximo} fotos para imprimir`;
    actualizarContadorUI();
}

function aplicarEstadoAula(resultado){
    limiteMaximo=resultado.limite??limiteMaximo;
    fotosSeleccionadas=resultado.seleccion;
    seleccionYaEnviada=resultado.confirmada??true;
    seleccionAulaBase=resultado.base??[];
    seleccionAulaPendiente=resultado.pendiente??(!seleccionYaEnviada&&fotosSeleccionadas.length===limiteMaximo);
    descargaAula=resultado.descarga??'';
}

async function inicializarAula(){
    limiteMaximo=4;
    $('#grid-fotos').classList.add('masonry-aula');
    mostrarEstadoAula();
    $('#titulo-evento').textContent='Aula Turquesa';
    document.title='Aula Turquesa · Mr. Fiesta';
    $('#explorar').addEventListener('click',evento=>{
        evento.preventDefault();
        $('#galeria').scrollIntoView({behavior:'smooth'});
    });
    if(!/^[a-f0-9]{64}$/.test(tokenAula)){
        mostrarError('Este enlace no está disponible.');
        return;
    }
    try{
        const resultado=await solicitarAula('verAulaTurquesa',{progresiva:true});
        if(!resultado.success){
            mostrarError(resultado.error);
            return;
        }
        fotos=resultado.fotos;
        aplicarEstadoAula(resultado);
        renderizarFotos(fotos);
        mostrarEstadoAula();
        cargarPendientesAula();
    }catch(_){
        mostrarError('No fue posible cargar las fotografías. Recarga esta página para reintentar.');
    }
}

async function enviarSeleccionAula(){
    if(enviandoAula||seleccionYaEnviada||fotosSeleccionadas.length!==limiteMaximo)return;
    enviandoAula=true;
    $('#dialog-confirmar').close();
    $('#btn-enviar').textContent='Enviando…';
    actualizarContadorUI();
    try{
        const resultado=await solicitarAula('confirmarAulaTurquesa',{ids:fotosSeleccionadas});
        if(!resultado.success){
            toast(resultado.error);
            return;
        }
        aplicarEstadoAula(resultado);
        renderizarFotos(fotos);
        toast(`Tus ${limiteMaximo} fotos quedaron confirmadas para imprimir.`);
    }catch(_){
        toast('No se pudo confirmar. Intenta otra vez.');
    }finally{
        enviandoAula=false;
        mostrarEstadoAula();
    }
}

function actualizarEstadoFinal(){
    const btn=$('#btn-enviar');
    if(galeriaAprobada){
        btn.style.display='none';
        const destino=subfolderIdDrive||folderIdDrive;
        const link=$('#enlace-descarga');
        link.href=`https://drive.google.com/drive/folders/${destino}`;
        link.classList.add('show');
        $('#texto-instruccion').textContent='Tu selección está aprobada. Ya puedes descargar tus fotografías en alta definición.';
        $('#estado-hero').textContent='Selección aprobada';

        // --- INYECCIÓN DEL BOTÓN MÁGICO DE ÁLBUM DIGITAL ---
        const actionsContainer = $('#hero-actions-container');
        if(actionsContainer && !$('#btn-ver-album')){
            const btnAlbum = document.createElement('a');
            btnAlbum.id = 'btn-ver-album';
            btnAlbum.href = `album.html?galeria=${slugGaleria}`;
            btnAlbum.className = 'hero-action inline-flex items-center gap-2 border border-amber-300/40 bg-amber-300/10 hover:bg-amber-300/20 text-amber-300 transition-all duration-300';
            btnAlbum.innerHTML = `Ver Álbum Digital <i data-lucide="book-open" size="18"></i>`;
            actionsContainer.appendChild(btnAlbum);
            if(typeof lucide !== 'undefined'){
                lucide.createIcons();
            }
        }
    }else if(seleccionYaEnviada){
        btn.textContent='Selección enviada';
        $('#texto-instruccion').textContent='Tu selección fue enviada al estudio correctamente.';
        $('#estado-hero').textContent='Esperando aprobación';
    }
}

function mostrarError(text){
    $('#titulo-evento').textContent='Galería no disponible';
    $('#grid-fotos').innerHTML=`<div class="empty">${escapeHtml(text)}</div>`;
    $('#selection-bar').style.display='none';
}

function abrirConfirmacion(){
    if(aulaTurquesa&&(enviandoAula||seleccionYaEnviada||fotosSeleccionadas.length!==limiteMaximo))return;
    if(!fotosSeleccionadas.length){
        toast('Elige al menos una fotografía.');
        return;
    }
    $('#dialog-texto').textContent=`Enviarás ${fotosSeleccionadas.length} fotografía${fotosSeleccionadas.length===1?'':'s'} al estudio.`;
    $('#dialog-confirmar').showModal();
}

async function enviarSeleccion(){
    if(aulaTurquesa)return enviarSeleccionAula();
    const dialog=$('#dialog-confirmar'),confirmar=$('#confirmar-envio');
    dialog.close();
    confirmar.disabled=true;
    const btn=$('#btn-enviar');
    btn.textContent='Enviando…';
    btn.disabled=true;

    await _supabase.from('selecciones').delete().eq('galeria_id',galeriaUuid);
    const registros=fotosSeleccionadas.map(foto_id=>({galeria_id:galeriaUuid,foto_id}));
    const {error}=await _supabase.from('selecciones').insert(registros);
    if(error){
        toast(`No se pudo guardar: ${error.message}`);
        btn.textContent='Finalizar selección';
        btn.disabled=false;
        confirmar.disabled=false;
        return;
    }
    try{
        const response=await fetch(APPS_SCRIPT_URL,{
            method:'POST',
            headers:{'Content-Type':'text/plain;charset=utf-8'},
            body:JSON.stringify({action:'procesarSeleccion',folderId:folderIdDrive,ids:fotosSeleccionadas})
        });
        const resultado=await response.json();
        if(resultado.success){
            subfolderIdDrive=resultado.subfolderId;
            await _supabase.from('galerias').update({subfolder_id:subfolderIdDrive}).eq('id',galeriaUuid);
            seleccionYaEnviada=true;
            btn.textContent='Selección enviada';
            toast('Tu selección fue enviada al estudio.');
            $('#texto-instruccion').textContent='Tus favoritos ya fueron entregados al estudio.';
            actualizarContadorUI();
        }else{
            toast(`La selección se guardó, pero Drive informó: ${resultado.error||'un detalle'}`);
            btn.textContent='Finalizar selección';
            btn.disabled=false;
        }
    }catch(e){
        console.error(e);
        toast('No se pudo conectar con el servidor.');
        btn.textContent='Finalizar selección';
        btn.disabled=false;
    }finally{
        confirmar.disabled=false;
    }
}

$('#btn-enviar').addEventListener('click',abrirConfirmacion);
$('#cancelar-envio').addEventListener('click',()=>$('#dialog-confirmar').close());
$('#confirmar-envio').addEventListener('click',enviarSeleccion);
$('#cerrar-lightbox').addEventListener('click',cerrarLightbox);
$('#anterior-foto').addEventListener('click',()=>moverLightbox(-1));
$('#siguiente-foto').addEventListener('click',()=>moverLightbox(1));
$('#favorito-lightbox').addEventListener('click',()=>{
    const card=document.querySelector(`.photo-card[data-id="${fotos[indiceLightbox].id}"]`);
    alternarSeleccion(fotos[indiceLightbox].id,card);
});

document.addEventListener('keydown',e=>{
    if(!$('#modal-lightbox').classList.contains('open'))return;
    if(e.key==='Escape')cerrarLightbox();
    if(e.key==='ArrowRight')moverLightbox(1);
    if(e.key==='ArrowLeft')moverLightbox(-1);
});

let touchStart=0;
$('#modal-lightbox').addEventListener('touchstart',e=>touchStart=e.changedTouches[0].screenX,{passive:true});
$('#modal-lightbox').addEventListener('touchend',e=>{
    const d=e.changedTouches[0].screenX-touchStart;
    if(Math.abs(d)>45)moverLightbox(d>0?-1:1);
},{passive:true});

if(aulaTurquesa)inicializarAula();
else inicializarGaleria();
