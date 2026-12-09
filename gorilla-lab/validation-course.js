import {BoxGeometry,CylinderGeometry,Vector3} from 'three';
import {blackwaterTextures as tile} from './blackwater-textures.js';
import {makePiece,surfacePresets} from './map-format.js';
import {createBuiltinModelTemplates} from './model-assets.js';
import {modelBounds,normalizeModelPack} from './model-pack.js';
import {sculptPose} from './sculpt-format.js';
import {courseTrigger} from './lunar-course.js';

const station=(id,title,location,tests)=>({id,title,location,tests:tests.map(([action,expected],index)=>({
  id:id+'.'+String(index+1).padStart(2,'0'),action,expected,
}))});

export const VALIDATION_STATIONS=[
  station('00','Accueil et enveloppe','Devant le sas de départ',[
    ['Entrer sur la carte depuis le menu PC.','Le joueur apparaît sur la dalle sèche, face au couloir.'],
    ['Suivre le mur extérieur à la lampe torche, en regardant son joint au sol.','Aucun jour sous le mur ni trou dans les angles.'],
    ['Viser les joints mur-plafond et marcher près des quatre coins.','Le plafond rejoint les quatre murs, sans ouverture sur le ciel.'],
    ['Revenir au départ depuis les commandes.','Le joueur revient sur le repère du sas, face au couloir.'],
    ['Passer de qualité faible à élevée.','Les postes restent en place et les textures reviennent sans double affichage.'],
    ['Consulter le diagnostic de chargement.','La préparation, le premier affichage et les textures ont chacun une mesure.'],
  ]),
  station('01','Atelier mécanique','Table à gauche du sas',[
    ['Saisir puis lâcher la petite boule seule.','Elle tombe, rebondit et finit par se stabiliser.'],
    ['Faire percuter la seconde boule par la première.','La seconde est déplacée lors du choc.'],
    ['Empiler les deux briques puis les faire glisser hors de la table.','La pile tient au repos puis se désassemble au bord.'],
    ['Lancer le petit cube contre le grand rectangle, puis inverser.','À vitesse comparable, le grand rectangle réagit moins au même choc.'],
    ['Lâcher côte à côte les deux cubes de même taille.','Le cube coloré à faible gravité arrive après le cube gris.'],
    ['Guider la roue le long de la dalle de mécanique.','Elle roule sur sa tranche et réagit aux contacts.'],
    ['Transporter une brique dans chaque main en VR.','Chaque main garde et lâche indépendamment sa brique.'],
  ]),
  station('02','Carrière et filons','Zone ouest, deux fosses de part et d’autre du pont',[
    ['Prendre la pioche posée près de l’entrée de la carrière.','Le manche se saisit et reste attaché à la main.'],
    ['Frapper le milieu de la fosse sud jusqu’à obtenir un creux.','Le sol se creuse localement et le joueur peut franchir le creux.'],
    ['Depuis le pont, suivre le projecteur et frapper le fond de la galerie.','Le front de taille recule sous un plafond intact. Le passage débouche au nord.'],
    ['Frapper la bordure de béton avec le même geste.','La bordure conserve sa forme.'],
    ['Récolter un éclat de cuivre puis un de quartz en espaçant les impacts.','Les éclats ont la couleur du filon et le quartz demande plus de coups.'],
    ['Ramasser un éclat, puis épuiser le petit filon de cuivre.','L’éclat est saisissable. Le filon finit par ne plus en produire.'],
    ['Rester sur la fosse sud plus de 12 secondes, puis la quitter plus de 12 secondes.','Le creux persiste en présence du joueur et se rebouche après sa sortie.'],
    ['Creuser la fosse nord, sortir 15 secondes, puis relancer la carte.','La fosse reste creusée pendant l’attente puis revient à son état initial au rechargement.'],
    ['Ouvrir les réglages d’une fosse et modifier son délai dans l’atelier de cartes.','Le délai choisi survit à un export et une réimportation.'],
    ['Modifier la réserve du filon et l’apparence de la pioche dans l’atelier de modèles.','La réserve et les pièces de la pioche sont éditables.'],
  ]),
  station('03','Bassins et immersion','Bassin calme au sud-est, bassin agité au nord-est',[
    ['Comparer la surface des deux bassins depuis la passerelle.','Le bassin sud reste plan. Le bassin nord montre des vagues et un motif de surface.'],
    ['Descendre lentement par l’escalier nord et rester à hauteur des crêtes.','Le filtre réagit à la hauteur locale de la surface.'],
    ['Passer sous l’eau, nager puis ressortir par chaque accès.','Le filtre s’arrête à la sortie et chacun des deux accès rejoint une dalle sèche.'],
    ['Faire tomber le même objet dans les deux bassins.','Les sons de contact et l’intensité des particules diffèrent.'],
    ['Tremper une main VR et répéter après l’avoir ressortie.','Une nouvelle éclaboussure correspond à chaque entrée distincte de la main.'],
    ['Déposer un objet dans la partie agitée et le regarder dériver.','L’objet est entraîné vers le nord par le courant réglé.'],
    ['Faire dix petits contacts consécutifs en restant à la surface.','Les effets disparaissent rapidement et ne s’accumulent pas indéfiniment.'],
    ['Couper les deux effets du bassin sud dans l’atelier de cartes, puis relancer cet exemplaire.','Le contact avec le bassin sud devient silencieux et sans particules.'],
  ]),
  station('04','Console et pupitre','Bureau en face du mur de séparation central',[
    ['Viser le bouton Marche sur la façade de la tour avec E sur PC ou la gâchette en VR.','Le moniteur affiche son démarrage puis les options.'],
    ['Viser les deux flèches du clavier.','Le curseur se déplace dans les deux sens et les légendes sont lisibles.'],
    ['Sélectionner un préréglage graphique puis utiliser Entrée.','Le préréglage change dans les paramètres du jeu.'],
    ['Tourner la molette du terminal.','La sélection change d’une ligne.'],
    ['Sélectionner Appeler la Vigie puis Entrée.','La Vigie du secteur 05 confirme la liaison.'],
    ['Actionner le bouton orange séparé.','Le bouton envoie le signal au même destinataire sans modifier la saisie de la console.'],
    ['Couper puis réactiver l’écran.','L’état hors ligne et l’écran actif sont visuellement distincts.'],
    ['En VR, actionner une touche avec chaque main en vérifiant les retours.','La touche ciblée réagit. La main utilisée reçoit une impulsion si le contrôleur la prend en charge.'],
    ['Ouvrir le préréglage de console dans l’atelier de modèles.','L’écran, les touches, les options et leurs actions sont éditables.'],
  ]),
  station('05','Vigie et réactions','Aire clôturée au sud-est',[
    ['Debout sur le repère vert, viser le torse du robot avec E ou la gâchette.','La Vigie salue et indique le rôle de la zone orange.'],
    ['Essayer la même interaction depuis l’arrière.','La réaction directionnelle de face ne se déclenche pas.'],
    ['Essayer depuis le sas, hors de portée.','Aucune réaction directe de la Vigie.'],
    ['Viser la Vigie à travers le panneau opaque de contrôle.','Le panneau bloque l’interaction directe.'],
    ['Entrer sur le repère orange, face au robot de droite.','Le détecteur d’accès réagit à l’entrée et annonce la fonction de sa zone.'],
    ['Sortir du repère, attendre deux secondes puis rentrer.','La séquence peut jouer de nouveau.'],
    ['Ouvrir les réactions de la Vigie dans l’atelier et modifier son message.','Le type Interaction directe, la direction et le texte sont exposés dans l’atelier.'],
  ]),
  station('06','Surfaces et appuis','Quatre pistes à gauche du secteur mécanique',[
    ['Lancer la même boule depuis le repère sur la dalle sèche, puis sur la glace.','La boule roule plus loin sur la piste à faible adhérence.'],
    ['Lâcher la même boule sur le béton puis le caoutchouc.','Les hauteurs de rebond sont différentes.'],
    ['Comparer un saut identique sur la dalle sèche et sur celle à faible gravité.','Le temps en l’air change à gravité abaissée.'],
    ['Percuter de la même façon les quatre zones et écouter.','Les profils béton, verre, caoutchouc et grille se distinguent.'],
    ['En VR, pousser une fois le sol puis maintenir le contact.','Une impulsion d’appui est perceptible à l’entrée du contact, sans vibration continue.'],
    ['Désactiver Vibration des appuis et recommencer.','Le retour d’appui cesse. Les contacts physiques continuent.'],
    ['Dans Debug, lancer séparément les tests gauche et droit en VR.','Le retour correspond à la commande choisie ou le diagnostic indique un contrôleur non compatible.'],
  ]),
  station('07','Belvédère et sas lunaire','Escalier au nord du couloir central',[
    ['Courir sur les dix marches du couloir central sans sauter.','L’escalier se monte d’une traite et débouche sur le palier.'],
    ['Parcourir la galerie jusqu’aux trois garde-corps.','Les garde-corps arrêtent le déplacement à chaque bord de la galerie.'],
    ['Redescendre par les marches puis remonter par la rampe adjacente.','Les deux accès débouchent sur le même palier et sur la circulation sèche.'],
    ['Avancer dans le sas aux balises cyan.','La carte Lune 94 se charge et on peut revenir à Aqueduc par son sas.'],
    ['Progresser sur les deux pistes de gravité, puis visiter le cratère.','Le saut, les objets lancés et les pentes se ressentent différemment.'],
    ['Réimporter le JSON dans l’atelier de cartes et en modifier un panneau.','La carte reste éditable avec ses zones, textures, entités et objets placés.'],
    ['Entrer et sortir de la VR deux fois depuis le sas.','Le jeu reprend le suivi des deux mains et du casque sans gel à chaque retour.'],
  ]),
];

export const LUNAR_STATIONS=[
  station('08','Gravité et trajectoires','Deux pistes bleues à gauche de l’arrivée',[
    ['Sauter au même repère sur les deux pistes.','Le saut lunaire dure plus longtemps.'],
    ['Lancer les deux boules à la même vitesse.','La boule de la piste lunaire décrit un arc plus long.'],
    ['Modifier la gravité d’une piste dans l’atelier et relancer.','Le nouveau réglage affecte la chute après rechargement.'],
  ]),
  station('09','Cratère et adhérence','Cratère au nord-ouest, pistes violettes sur le chemin',[
    ['Descendre au fond du cratère puis remonter par son versant.','La caméra et les contacts suivent le relief.'],
    ['Comparer le freinage et le rebond des deux pistes violettes.','La glace et le caoutchouc réagissent différemment.'],
    ['Viser successivement le versant, le sol plat et le bord en mode téléportation VR.','Le repère distingue les surfaces accessibles et les pentes trop fortes.'],
  ]),
  station('10','Excavation traversante','Deux massifs balisés ambre et brun à droite',[
    ['Ramasser la pioche puis laisser tomber le manche ou un minerai près du massif.','Aucune excavation ne commence.'],
    ['PC : viser une paroi et frapper avec V. VR : donner un coup de pioche.','La roche s’enlève localement, avec un plafond intact au-dessus.'],
    ['Creuser de part en part sous le plafond et ressortir de l’autre côté.','Le passage sert de vraie galerie et les deux faces communiquent.'],
    ['Comparer les massifs de gauche et de droite, puis régler dureté, rayon et taille des cellules dans l’atelier.','Le second massif est plus dur. Les nouvelles dimensions se conservent après export.'],
  ]),
];

function robotSculpt(color,reactions,acknowledge=false){
  const vertices=[],indices=[];
  function part(geometry,x,y,z){
    const points=geometry.attributes.position,start=vertices.length/3;
    for(let i=0;i<points.count;i++){
      vertices.push(Math.round(1000*(points.getX(i)+x)),Math.round(1000*(points.getY(i)+y)),
        Math.round(1000*(points.getZ(i)+z)));
    }
    for(const index of geometry.index.array)indices.push(start+index);
    geometry.dispose();
  }
  const block=(x,y,z,w,h,d)=>part(new BoxGeometry(w,h,d),x,y,z);
  block(0,.70,0,.49,.43,.27);
  block(0,1.10,0,.34,.29,.28);
  block(0,1.10,-.17,.30,.095,.07);
  block(0,.86,-.136,.20,.10,.045);
  if(acknowledge)part(new CylinderGeometry(.025,.025,.18,8),.12,1.315,.03);
  for(const s of [-1,1]){
    block(s*.31,.89,0,.13,.18,.16);block(s*.39,.65,0,.12,.27,.15);
    block(s*.41,.48,-.012,.11,.08,.15);block(s*.15,.38,0,.13,.31,.16);
    block(s*.16,.115,-.04,.18,.14,.27);
    part(new CylinderGeometry(.07,.07,.07,10).rotateZ(Math.PI/2),s*.32,.94,0);
  }
  const rest=sculptPose(),wave=sculptPose(),answer=sculptPose();
  wave[1][1]=acknowledge?15:-18;
  const arm=acknowledge?11:2;
  wave[arm][2]=acknowledge?-55:42;wave[arm+1][0]=-42;
  answer[1][0]=15;
  answer[arm][2]=acknowledge?-30:22;answer[arm+1][0]=-64;
  return {base:'cube',vertices,indices,color,finish:'satin',skinBlend:0.03,reactions,
    surfaceStamps:[[-.085,1.11,-.205,0,0,-1,.048,0,1,1,0,1,acknowledge?0x88f8d7:0xffa442],
      [.085,1.11,-.205,0,0,-1,.048,0,1,1,0,1,acknowledge?0x88f8d7:0xffa442]],
    clips:[[{duration:.85,pose:rest}],[],[],[
      {duration:.27,pose:wave},{duration:.30,pose:answer},{duration:.31,pose:rest},
    ]],hitbox:{radius:.43,height:1.39,base:0}};
}

export function createValidationCourse(){
  const templates=new Map(createBuiltinModelTemplates().map(model=>[model.assetId,model]));
  const pieces=[];
  const box=(name,x,y,z,w,h,d,material,extra={})=>{
    const piece=makePiece({name,x,y,z,w,h,d,material,...extra});
    pieces.push(piece);
    return piece;
  };
  const rect=(name,x0,x1,z0,z1,top=0,material=9,extra={})=>
    box(name,(x0+x1)/2,top-.16,(z0+z1)/2,x1-x0,.32,z1-z0,material,{texture:tile[3],...extra});
  const wall=(name,x,z,w,d,bottom=-2.56,top=4.5,extra={})=>
    box(name,x,(bottom+top)/2,z,w,top-bottom,d,9,{texture:tile[2],...extra});
  const rail=(name,x,z,w,d,bottom=0)=>box(name,x,bottom+.55,z,w,1.10,d,13,{color:'#565038',texture:tile[4]});
  const model=(asset,name,x,y,z,w,h,d,extra={})=>box(name,x,y,z,w,h,d,9,{
    model:structuredClone(templates.get(asset)),...extra,
  });
  const lamp=(x,z,color,range=10)=>box('Rampe de sécurité',x,4.27,z,2.4,.09,.16,4,{
    solid:false,color,lamp:{color,power:69,range,permanent:true},texture:tile[5],
  });
  const marker=(name,x,z,color,top=0)=>box(name,x,top+.011,z,.70,.018,.70,13,{solid:false,color});
  const plaque=(id,x,z,bottom=0,yaw=0)=>{
    box('Plaque '+id,x,bottom+2.35,z,3.12,.78,.055,9,{solid:false,texture:plaques[id],uvScale:1.2,yaw});
    for(const offset of [-1.34,1.34]){
      box('Montant de signalétique',x+offset,bottom+1,z-.045,.06,2,.07,13,{solid:false,color:'#454d53'});
    }
  };

  rect('Radier étanche',-18.2,18.2,-15.2,15.2,-2.36);
  rect('Dalle d’accueil',-18.2,18.2,4,15.2);
  box('Allée du quai technique',0,.024,8.35,4.2,.048,10.4,9,{texture:tile[6],color:'#bbc5c7'});
  for(const x of [-2.18,2.18]){
    box('Liseré du quai',x,.031,8.35,.09,.062,10.4,13,{color:'#e4b85e'});
    for(const z of [6.8,12.4])box('Jambage de la station',x*1.22,2.24,z,.38,4.48,.46,13,{
      color:'#3a646b',texture:tile[6],
    });
  }
  for(const z of [6.8,12.4])box('Traverse de la station',0,4.22,z,5.75,.41,.46,13,{
    color:'#3a646b',texture:tile[6],
  });
  rect('Couloir principal',-4,4,-15.2,4);
  rect('Liaison ouest',-18.2,-4,-1,4);
  rect('Bordure extérieure carrière',-18.2,-16.2,-15.2,-1);
  rect('Accès intérieur carrière',-6,-4,-15.2,-1);
  rect('Limite nord carrière',-16.2,-6,-15.2,-13);
  rect('Pont d’observation carrières',-16.2,-6,-8,-6,0,13,{texture:tile[4],surfaceSound:{clip:'grating'}});
  rect('Limite sud carrière',-16.2,-6,-2,-1);
  rect('Coursive ouest des bassins',4,6,-15.2,4);
  rect('Coursive est des bassins',16,18.2,-15.2,4);
  rect('Passerelle entre bassins',6,16,-6,-4,0,13,{texture:tile[4],surfaceSound:{clip:'grating'}});
  rect('Coursive nord des bassins',6,16,-15.2,-13);
  rect('Rive sud du bassin calme',6,16,2,4);
  rect('Fond du bassin agité',6,16,-13,-6,-2.20,8,{texture:tile[0],uvScale:.68});
  rect('Fond du bassin calme',6,16,-4,2,-1.55,8,{texture:tile[0],uvScale:.68});

  wall('Parement extérieur ouest',-18,0,.4,30.4);
  wall('Parement extérieur est',18,0,.4,30.4);
  wall('Parement extérieur nord',0,-15,36.4,.4);
  wall('Parement extérieur sud',0,15,36.4,.4);
  box('Toiture béton continue',0,4.71,0,36.4,.42,30.4,9,{texture:tile[2]});
  for(const z of [-11,-5,1,7,13]){
    box('Poutre du plafond',0,4.36,z,36,.28,.18,9,{texture:tile[6]});
  }
  for(const [x,z,c] of [[0,11,'#e4f6e8'],[-11,10,'#ffc386'],[-11,0,'#ffd194'],[-11,-10,'#ffc386'],
    [0,2,'#b8e3f5'],[13,10,'#c6f5df'],[12,-1,'#a7ebfa'],[12,-10,'#78d2fb'],[0,-11,'#cdf4e8']]){
    lamp(x,z,c);
  }

  for(const w of [
    ['Jupe bassin calme ouest',5.892,-1,.20,6],['Jupe bassin calme est',16.108,-1,.20,6],
    ['Jupe bassin calme nord',11,-4.108,10.38,.20],['Jupe bassin calme sud',11,2.108,10.38,.20],
    ['Jupe bassin agité ouest',5.892,-9.5,.20,7],['Jupe bassin agité est',16.108,-9.5,.20,7],
    ['Jupe bassin agité nord',11,-13.108,10.38,.20],['Jupe bassin agité sud',11,-5.892,10.38,.20],
  ])wall(...w,-2.20,-.034,{texture:tile[0],uvScale:.68});
  box('Eau calme',11,-.84,-1,10,1.42,6,8,{solid:false,water:{
    color:'#316673',deep:'#102f39',filter:'#305e70',waves:0,waveHeight:0,clarity:5.5,
    reflectionColor:'#689aab',roughness:.12,reflection:.85,opacity:.46,
    affectProps:true,contactSound:'pool',contactVolume:.55,contactParticles:.65,
  }});
  box('Eau agitée',11,-1.27,-9.5,10,1.88,7,8,{solid:false,water:{
    color:'#286a86',deep:'#092c46',filter:'#264b66',waves:.72,waveHeight:.21,wavelength:3.1,
    reflectionColor:'#5888a7',roughness:.2,reflection:.88,opacity:.78,foam:.75,foamThreshold:.31,rippleStrength:.85,rippleScale:.48,spread:1,irregularity:1,
    direction:62,speed:1.65,current:1.23,currentDirection:180,verticalCurrent:.14,affectProps:true,
    contactSound:'heavy',contactVolume:.9,contactParticles:1.65,surfaceImage:waterDetail,surfaceMix:.28,surfaceScale:5,
  }});
  const stairs=(name,x0,x1,z0,z1,start,end,count)=>{
    const tread=(z0-z1)/count,rise=(end-start)/count;
    for(let i=0;i<count;i++){
      const height=(i+1)*rise;
      box(name+' '+String(i+1).padStart(2,'0'),(x0+x1)/2,start+height/2,z0-(i+.5)*tread,x1-x0,height,tread,13,{
        texture:tile[4],surfaceSound:{clip:'grating'},
      });
    }
  };
  stairs('Sortie du bassin calme',12.4,15.3,-.25,-4,-1.55,0,8);
  stairs('Sortie du bassin agité',12.4,15.3,-8.60,-13,-2.20,0,11);
  for(const [x,z,w,d] of [[16.1,-9.5,.18,7],[16.1,-1,.18,6],[9.2,-13.1,6.4,.12],[9.2,-4.1,6.4,.12]]){
    rail('Garde-corps des bassins',x,z,w,d);
  }
  marker('Repère section calme',11,3.10,'#64bdd2');
  marker('Repère section agitée',6.9,-5,'#64bdd2');

  for(const [name,z,depth,reset,ore,digHardness] of [['Fosse sud : retour après 12 s',-4,4,12,'copper',1.0],
    ['Fosse nord : retour au rechargement',-10.5,5,0,'quartz',1.4]]){
    box(name,-11.1,0,z,10.2,.10,depth,3,{texture:tile[7],terrain:{
      detail:40,diggable:true,digResetSeconds:reset,ore,oreYield:5,thickness:.20,digHardness,digRadius:.56,digDepth:1.55,
    }});
  }
  model('spawn-pickaxe','Pioche du banc',-5.3,.24,-3.15,.22,.62,.11,{roll:75,solid:false});
  const copper=model('vein-copper','Filon cuivre · réserve 3',-14.4,.37,-3.0,.97,.74,.84);
  copper.model.mining.reserve=3;
  const quartz=model('vein-quartz','Filon quartz · réserve 4',-13.6,.39,-9.6,1.07,.78,.86);
  quartz.model.mining.reserve=4;
  marker('Accès au creusement sud',-5.06,-3,'#b6a36b');
  marker('Accès au creusement nord',-5.06,-9.2,'#b6a36b');
  rect('Semelle traversante de la galerie',-12.95,-9.85,-13.02,-7.95,.09,13,{texture:tile[4]});
  box('Galerie sous roche · creuser la paroi du fond',-11.4,1.27,-10.65,2.8,2.36,3.8,3,{
    texture:tile[2],color:'#b8a398',
    excavation:{profile:'gallery',openingWidth:1.55,openingHeight:1.8,entryDepth:1.1,
      cellSize:.26,radius:.52,hardness:1.1},
  });
  box('Projecteur du front de taille',-11.4,2.58,-8.60,.55,.13,.20,4,{
    solid:false,color:'#f9ba68',lamp:{color:'#ffbe75',power:24,range:5,permanent:true},
  });
  pieces.push(courseTrigger('aqueduc-gallery','Consigne front de taille',-11.4,1.0,-8.21,2.5,2,1.6,{
    notice:'GALERIE • Prends la pioche. Frappe la paroi au fond avec V sur PC ou avec un coup en VR. Traverse jusqu’à la dalle nord.',
  }));

  const physicsProp=(asset,name,x,y,z,size,extra={})=>model(asset,name,x,y,z,...size,{solid:false,...extra});
  const pads=[
    ['Béton sec',-14.8,4.3,9,'#aebdb6',3,'concrete',{}],
    ['Glace',-11.2,4.3,12,'#97dce9',0,'glass',surfacePresets.ice],
    ['Caoutchouc',-7.6,4.3,13,'#b47155',4,'rubber',surfacePresets.rubber],
    ['Grille · faible gravité',-4.1,4.3,13,'#b1ce7b',4,'grating',surfacePresets.moon],
  ];
  for(const [name,x,z,material,color,texture,clip,preset] of pads){
    box(name,x,.025,z,3.2,.05,4.3,material,{color,texture:tile[texture],surfaceSound:{clip},...preset});
    marker('Départ : '+name,x,6.00,color,.05);
  }
  box('Table d’essais mécaniques',-11,.33,10.05,5,.66,1.04,9,{texture:tile[6],surfaceSound:{clip:'steel'}});
  physicsProp('spawn-ball','Boule A',-13,.83,10,[.32,.32,.32]);
  physicsProp('spawn-ball','Boule B',-12.40,.83,10,[.32,.32,.32],{yaw:30});
  physicsProp('spawn-brick','Brique A',-11.8,.76,10,[.28,.19,.16]);
  physicsProp('spawn-brick','Brique B',-11.4,.76,10,[.28,.19,.16]);
  physicsProp('spawn-cube','Cube léger',-10.89,.83,10,[.29,.29,.29]);
  physicsProp('spawn-large-rectangle','Bloc lourd',-10.03,.96,10,[.86,.55,.64]);
  const lowGravity=physicsProp('spawn-cube','Cube à gravité réduite',-9.17,.83,10,[.29,.29,.29],{gravity:.28});
  lowGravity.model.name='Cube à gravité réduite';
  lowGravity.model.parts[0].color='#ffb553';
  physicsProp('spawn-wheel','Roue du banc',-7.05,.34,9,[.59,.66,.29]);
  physicsProp('spawn-ball','Boule pour les bassins',8,.20,3.15,[.32,.32,.32]);
  physicsProp('spawn-flashlight','Torche de service',-.8,.17,10.2,[.33,.22,.22],{sceneryId:'blackwater-pickup'});

  const consoleModel=templates.get('workshop-console-r93')??templates.get('workshop-console');
  const [normalizedConsole]=normalizeModelPack({version:1,models:[consoleModel]}).models;
  const consoleSize=modelBounds(normalizedConsole).getSize(new Vector3());
  const consoleHeight=consoleSize.y*.70;
  const controlDesk=model(consoleModel.assetId,'Bureau de contrôle',.4,consoleHeight/2,4.45,consoleSize.x,consoleHeight,consoleSize.z,{yaw:180});
  controlDesk.model.parts.find(part=>part.reaction?.mode==='terminal').reaction.options.push(
    {label:'Transfert lunaire',action:'portal',value:'exercise:lunar'}
  );
  const button=model('workshop-button','Interphone orange · Appeler la Vigie',2.30,1.17,4.5,.30,.30,.10,{yaw:180});
  button.model.parts[1].reaction.signal='terminal-valider';
  button.model.parts[1].reaction.messageOn='Interphone • Appel envoyé à la Vigie du secteur 05.';
  box('Socle du bouton auxiliaire',2.30,.53,4.47,.35,1.06,.36,9,{texture:tile[6]});
  marker('Repère d’interaction console',.4,5.86,'#72bfb0');
  box('Balise de console',2.30,1.48,4.47,.14,.12,.15,4,{
    solid:false,lamp:{color:'#ff9d55',power:3,range:2,permanent:true},
  });
  pieces.push(courseTrigger('aqueduc-console','Consigne terminal',.75,1,6.42,3.8,2,1.25,{
    notice:'TERMINAL • Marche, flèches, puis Entrée.',
  }));
  pieces.push(courseTrigger('aqueduc-interphone','Consigne interphone orange',2.43,1,5.25,.84,2,1.1,{
    notice:'INTERPHONE • Active le bouton pour la Vigie.',
  }));

  wall('Cloison du poste Vigie',11.4,6.15,10.8,.20,0,2.4);
  rail('Limite ouest du poste Vigie',7.4,9.3,.18,3.8);
  rail('Limite est du poste Vigie',16.8,10.8,.18,9);
  wall('Écran opaque de visée',12.35,9.05,.14,1.16,0,2.36);
  rect('Estrade de la Vigie',9.4,12.6,7.15,9.64,.1,9,{texture:tile[6]});
  marker('Interaction face de la Vigie',11,9.85,'#73deae');
  marker('Zone de déclenchement ambre',14.2,12.55,'#e0a45f');
  pieces.push(courseTrigger('aqueduc-vigie','Consigne Vigie',11,1,10.7,3.7,2,1.25,{
    notice:'TEST DE LA VIGIE • Debout sur le repère vert, vise le robot et interagis. Repère orange : détecteur séparé.',
  }));

  stairs('Marche du belvédère',-3.20,-.40,-3,-7,0,2,10);
  box('Massif du palier',-1.10,1,-10,5.1,2,6,9,{texture:tile[3]});
  box('Rampe du belvédère',.51,1,-5,1.56,2,4,13,{
    primitive:'ramp',texture:tile[4],surfaceSound:{clip:'grating'},
  });
  const rails=[
    [-3.57,-10,.16,6], [1.37,-10,.16,6], [-1.10,-12.92,5.1,.16],
  ];
  for(const [x,z,w,d] of rails)rail('Garde-corps du belvédère',x,z,w,d,2);
  for(const x of [-3.25,-.35,1.37]){
    box('Main courante sur escalier',x,1.88,-5,.08,.08,4.47,6,{pitch:26.56,texture:tile[1]});
    for(const i of [1,4,7,9])box('Potelet d’escalier',x,.50+i*.2,-3.2-i*.4,.10,1,.10,6,{texture:tile[1]});
  }
  box('Socle témoin chrome',-2.62,2.31,-10.77,.67,.62,.70,9,{texture:tile[6]});
  model('chrome-sphere','Témoin chrome du sas',-2.62,2.91,-10.77,.51,.51,.51,{solid:false});
  for(const x of [-1.76,.10]){
    box('Arche lunaire · montant',x,3.12,-11.56,.23,2.24,.33,6,{color:'#435772',texture:tile[1]});
    box('Arche lunaire · balise',x,4.24,-11.56,.22,.11,.25,6,{solid:false,
      lamp:{color:'#7aedd4',power:7,range:3,permanent:true}});
  }
  box('Arche lunaire · linteau',-.83,4.26,-11.56,2.08,.22,.33,6,{color:'#435772',texture:tile[1]});
  box('Repère cyan du sas lunaire',-.83,2.021,-11.30,1.3,.018,.80,6,{solid:false,color:'#54dcd4'});
  box('Champ animé du transfert lunaire',-.83,3.14,-11.54,1.72,2.10,.06,6,{
    solid:false,color:'#68f4d8',sceneryId:'transit-field',
  });
  pieces.push(courseTrigger('aqueduc-moon','Départ vers la Lune',-.83,3.02,-11.45,1.42,2.04,.90,{
    portal:'exercise:lunar',notice:'SAS CYAN • Départ vers la Lune 94',
  }));
  pieces.push(courseTrigger('aqueduc-sas-guide','Consigne sas lunaire',-.83,3,-8.70,2.6,2,1.7,{
    notice:'BELVÉDÈRE • Passe sous les balises cyan pour rejoindre la Lune. Le terminal propose aussi le trajet.',
  }));

  plaque('00',0,13.7,0,180);
  plaque('01',-11.1,9.4,0);
  plaque('02',-7.1,-1.65,0);
  plaque('03',8.4,3.8,0,180);
  plaque('04',.35,4.02,0);
  plaque('05',11.4,6.34,0);
  plaque('06',-12.1,2.0,0);
  plaque('07',2.75,-2.65,0);

  const entity=(name,x,y,z,yaw,reactions,extra={})=>({
    name,x,y,z,yaw,fixed:true,passive:true,look:'vigie',
    sculpt:robotSculpt(extra.color,reactions,extra.acknowledge),
  });
  return {format:'gorilla-lab-map',version:1,exercise:'validation',name:'AQUEDUC 94 — Station hydro-minière',worldSize:44,
    spawn:{x:0,y:.04,z:11.85,yaw:0},
    environment:{preset:2,sky:'color',skyColor:'#121a22',fog:true,fogColor:'#141f26',fogNear:20,fogFar:45,
      sunPower:.18,sunHalo:0,sunRadiance:.12,ambientPower:1.44,ambientColor:'#b9d1da',groundColor:'#55656c',
      bloomThreshold:2.1,shadowRange:25},
    soundZones:[
      {name:'Ventilation du secteur sec',x:0,y:1.4,z:9,w:35,h:4,d:12,clip:'district',mode:'loop',volume:.085,fadeDistance:2.2},
      {name:'Pompes de l’aqueduc',x:11,y:.25,z:-8,w:11,h:4,d:10,clip:'reactor',mode:'loop',volume:.10,fadeDistance:1.8},
    ],pieces,
    entities:[
      entity('Vigie · Identification face',11,.10,8.35,180,[
        {name:'Identification de face',type:'use',direction:'front',radius:2.5,height:2.5,center:[0,1.15,0],cooldown:1.5,
          actions:[{type:'message',text:'VIGIE • Identification validée. La zone orange teste le détecteur automatique.',duration:3.3},
            {type:'animation',slot:3,duration:.88}]},
        {name:'Signal de la console',type:'signal',channel:'terminal-valider',cooldown:.50,actions:[
          {type:'message',text:'VIGIE • Relais du secteur 05 confirmé. Contrôle le salut depuis le repère vert.',duration:3},
          {type:'animation',slot:3,at:.10,duration:.90},
        ]},
      ],{color:'#557b70',acknowledge:true}),
      entity('Automate · Détection de zone',14.2,0,13.14,180,[
        {name:'Entrée sur le repère ambre',type:'enter',direction:'any',radius:.83,height:2.55,center:[0,1,0],cooldown:1.6,
          actions:[{type:'message',text:'DÉTECTEUR • Zone orange franchie. Ressors puis reviens pour le réarmer.',duration:2.7},
            {type:'animation',slot:3,at:.35,duration:.9},{type:'scream',at:.42,sound:'growl',volume:.16}]},
      ],{color:'#b68045'}),
    ],
  };
}

// Embedded plaque and wave textures keep map exports portable.
const plaques={
  '00':'data:image/png;base64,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',
  '01':'data:image/png;base64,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',
  '02':'data:image/png;base64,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',
  '03':'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAMAAABrrFhUAAAAYFBMVEXz9ejq7eDO08lyx9iwtq96v8tuwdFrvMxntcRirLuGlZNboK9SkJ1OiZZaf4ZDdoFHZmw4ZG46WF8vU1w1TVIpSlImQEckNzwcNTwYNDsYMzoeMTchLzMcLzUbLTMZKzEsOhtmAAAFyklEQVR42u3bC5OaOhiAYUUmgIAIyGXlaP7/v2wSEq5uz+zWGUd5memS0JgmTy5f1O7uv41fOwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHgCgNz4BYCUhw1fAPQAW53+AEwAfjRtAAAAAAAAkNLfqWvvHRuTu6iM3/9FffT27vkkfdzZ6yY79fNsqvAX5d8OQF2eyR13+92+MxT7/vlxkV4AeA5gWubNADx5u3i73aXPHftR1TCnurscT4t0b2DGWQPsCguwKPNeAKZPGqBRN68fRG+3H8pM03OAfd93f1XmvQC6wuuXwEnd1Cq496PuX8ZlMqTnAAbOzYBpmbfbA7zargB5NtNa39TTk9kPpuk5wNlTnTcAizLvtwn6N9WjvVr/6odZA6pvukvFMj0HOKkp0EeBeZl32wR9s32fTc98GxFkcVQ7+75epacAmsu3kXNa5t02wcaE/yHEucXc6L19lZ4C6C3DAczLvxAgyMq6rfKoz4kkr9q2LlPxvwCeAxg6cXqUngE0+/HsNC//MoC4vprrKzXZ7GqvOvoO4H4xI3exQ29im3e8dE3Rnw+m6SWAmTb+qswLAeLW9fiazACu1V9Pgp0LgPpRI91k0BviND0/CZ6H0/O0zEsBRKXHPgiyLzXmgQbIk1AEsXp8jf/yXqDTK8Af53Hh66O9b06F0/QKwJwA5mVeCpCojqZu5NOxx/E8+7nvBnM18Ga7C9RSKMYeR25JfDqA2gHzfvPTa2DscapWRrQBgNDO9LA0+15g+xumrYP5cICo3+sSGwpD3dne4ivbxCdCeq+LRa6Dnpr012gEqLNwKzMg1SEvE8l8BlyvbbyRPUAPd9wHRHf8DeLcnQs+HECYc2AZ9geBSRQw54JkA2GwHN4EVPN9f34S+lwANdBt6I6Ek0WvDwKT/OcChGoNVLEIdOCvzHuDNBIHEZlzkdjCFyPp8O6v1UFQDNnrV7KNb4b0WLtIMAWo4618NRbltfoEKLMxLzYfCFV5Ip53EozzT/pyNI9EVKp7HYR91jwtD6qTsZCy/1Rl9m9WwfjpdynsjyZRG0835m09q9fbvA1Q9aody3rUOg7Ny/v2VYdUPQ/H1/8zQBYUbZXqRBpWI0ARJlJtIneZpCv0dNIf19B7lLR1lD4AWLx+zMczVtuOVT1Rfi9FMbSvElGrAYbX/ytAK9x0jsokGwHyJO7y/NA+AGhFvQYoRKvv7W8BXDtW9UTqeZQN7atElj0VoDzY6VyLm2mzA0izImlF8wAgS+QaIIvV/Xaofgvg2rGqJ8pvhaiG9lWiie7PBMiF61YsG70kbcOztE4SqcbarNnp9z33sJw13MQamRoVUTzeA4rFHlCsAFw7VvWoPSAox/ZVQibFMwEKNwP0NNN/BgA9+YJqPQOKSH43A7pD+dsZUExnwLQeFdPMJmjbpwCq+JkA9SG3dxNBh4anpp1qsFcA8xjoGpqLm1nAle5IHv0YwLVjVY8ahjxoh/YpANWCJwLIJCw7tftmkYkx9QCQfQNQB90jgHuYNnWYyluYqV08+3kUsO1Y1aMA7moKuPZVZnI9E+CWhSKubG2hDdCxNBFB/+vLOJ7OOzRMVf0GJLube5ipUbT1fHcOWAHYdqzq0VEgDzrXPg1wD58J8MNrFgP5b3IAAAAAAAAAAAC/MwQAAK8H4DdHtw0g+e3xLV9/APkK71QPogXxAAAAAElFTkSuQmCC',
  '04':'data:image/png;base64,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',
  '05':'data:image/png;base64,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',
  '06':'data:image/png;base64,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',
  '07':'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAMAAABrrFhUAAAAYFBMVEXz9eju8OTW2tCczquyw7WYyqiTw6OMupyor6mHtJd/q5GBnI5rkX58h4RmjHplf3ZWeGpQbmVKZl5BW1Y5UlA2SEoxQUUsRkYjPkEhNzsYMzoeMTUhLzMdLzQbLTIZKzGRxbjdAAAFWklEQVR42u3bCZOiOBiAYbQFBFTuAdqV/P9/OTmRq53Zql1tmzdVrSjJh3lyEKH1/tl48gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOA/ABAbTwAI8bHhBIAB2Gr3B2AE8K+6DQAAAAAAAEIcPZl2+6ST2788k3Zqx8472ix7b3dVz7nnpeM8tSl6rMSs7FG/f8jn739fAJkOXwMknpfbrO0CQG2mKwAqpe8BsBe3au95tf6w52HHHaD0zOZeKY3ySIC0b9Odt6umZVXMLtvJx1nM7wogxPkRQL/XeSq9dwYgn1LtMwfQ/aB7E4BruXdDYA1AVaVeQbIAN93UawC7/i0AzBTQjsbrYQZQ6EocXJd2eSyAmiSnZRVAezYDZxLzO0+Cx9vXALKND6Lb6aZcATgsAUzI7j0A5CRYH+fjewKgenOXeV4l1oaA6RrTIaCr3In3mQS7xUQ2AZCVz03G9TngsJgDrqk9dbwCIEirtmvySL9IP0fp9BVA+xhAdv/j3kvWAdJF79Exj4se8yyApLXVTf8WoK8Pj4eAGuaeV64A9L/O8iTQrQDU3vLM8hSAeFrfPwPYSeq6WAmaVAjTyt6+ny1t3UpwXy9WgnYdULxgJeg3qu2DQFW8DUajvpm8nn0XOJyv4hFAu7NDeg4gl/znTqwCVJ6dG54LcHJ9P5Mbl3v91fvZFr4NlrKhfT0Vdp+f5b3GlQQItwAgZ8B8mP7bocJqZsi3cD0gtB0/rPSsNwx62TE+oy0ARLKiiRzx9lToOr16u9zEFSHV1WM/l49VOmp09Ua8GYCLOhPm/uneA9TAqLZxTTA0Xb9NzInPzgHZZBH0owF8Xf8yNLVu7JeDdtj8+afByi2E1NKvMLW9TNdEPxtATn1d6JZ+yYdbHZvF0RYAQrkAbJIguMjn2l9bBf/0GyOX4btfZ098tdwMNnRnKLP1b239k9kq+OffGouLpmurNBh9DYq4N/glgF4fZEI0Jzl3qotYeeTH6rkJQqFfmnzaML3nl6/D7B5GrrP8KB/Fc8nFnZWLL2pnnA1x3XHn5f9/gIut4KUzF0CD8tqo97I0rEcA+tOO8xd95Zd3AF90RZDd97vk4s7KZUq3/WiGuO648/LPAuh06wtxDQpX3/KUPgSQf9kYQOYN+nkFXNx5ueajdrF13OG4rwIQcVj0uitfzevWvxbRQ4Bb6ddTgEa26LwCNu6iXJS6iPpxOO7zAfTlAtkEWRDmvSgCdy8gka3XrADY/HLsBqWYAqgu7fa7ZOMuymWRiW/jDsedl39aD5B3ONQYLl1LqI+l/r7uAW2YzwDqj26lBW+TucGVk72liO5xy9f1gNEB01g2otE3V9Pih3NAEXRTgDRar4CMuywXZUl2j+uO+0qAvlHj8hTq2TiL7Zh+ANCHk0mwzdVZYVkBG3deLov9Zhw3fNVZwJx39Xk8k2P1loZ+XNtPJT+pXkQmK+uAQs3619E6IEiq5TpgiLso16j+dY9rj/v8dQD/JgcAAAAAAAAAAPCbIQAAeG8Afjm6bQDBr8e3nH4D8UXpHGMyHWEAAAAASUVORK5CYII=',
};
const waterDetail='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwBAMAAAClLOS0AAAAMFBMVEXS0tK+vr6zs7Oqqqqjo6OdnZ2WlpaQkJCKioqDg4N9fX13d3dvb29lZWVZWVlHR0eUHqP/AAAEcElEQVR42gXBWVAbZQAA4H///FKGQrJHSsNVsruBthao2d1gD7VD2FTHamfaBXxTxzL1yc4449Rnn33wWYVWRx0rBOp0rE4lCU5H5cjuRqgtaJLdlDMce6Sl4TJZv8/14ZRolpKXgrc6ireaije30h9X1M1+9NpXkAgEAWFEVXM8QFO9ft1Jq7ajkwA+iYQJvpTQfk1gICDRGGnajpYADnzMM0K/xy6P6ZZTwDGmGweedFw3YArHQmGGwHXHlFPAoUSO4Aw1OwSzukXipBDGQTkWt7JPOD50BXcyUeTIa0Vgs+L6bHAtG88rNtnJVfF4DmHW+rK+liP4R/0T942RTLwaA16xa8rl/WBrhr7zi2DWSL6F4O/53aW0VFo4a6BIT9uyRzW+rN4GlNg1OeNPL6n5EY51HZGYvbMbE4SWE7emuIr09aaZ43d+hgZK2iWC7LkTmb+v5L8mdkm+oxieK4/VuHYa974/UZ69dnpNXBzNZ2bepPf4mtttRUQ72XtYvYYF+vi6z8r65kiVwrFC3w66Kq2CZHVm9G0b3+dDaze12Odkvc20I5Zu5LzrTuz5Ia6BFBoWpUrziwZ5vMNFna2c6+z8LVLz3d7GjfYu+IbvLrmc36912QF04+XgwrXWUezvR+jkvxyht3knG70uULVwu6l5/YJvjtmah6UJ0Z0Sa6cuHkKMJ2HKVTm8JPB3f/QbirqaCFGhK7tIDE8CM7Zi7xcINtCTB8ZPinqQojegwBGY3zK1sRQodEoM706ZcrwAMEhgREsYEJsDajbFEmyEtoGR0IEFcw48H2a6SylzLEEAGKYB6bacbBRamcdhUpA8tiPrdrlAAzJEY/70CJJXczRo4VYIvw7KmZTgUD07TDCjQWNEtywCx0gOxzzDCVNxhfnOy5aN3LZjrheBHepJU823svIPNoA9NEHCoA2MYdVMUQzfF3SsZEK3cgzGCEgcrHBrxeRgHQi0MsyyaT8nK7UAiojkj/GEmVSPaTaN8QfqgCerHG1XKxFgJbZ7yQGZ2PiLzZA/QR/2m8rxgTOu+olI3XZb6w2y+U/U+q3XP//WZcX13+gakuXxDqu2JeyTEsZ09EEDxlC9qBIYrgvqfuunGy9MvCptNzYNrhYTrae2qWPxavS+fthQZquU01BEjf6njhm9GDt8hK9E7PWtdnxB0QbesQ5R0sPeVDkzXDyon0E2Rnrf+4ZXN5WhnU8KgfNWkXHSw8oqUpIHTlKhq+YKrj1oiPswAQUuLwL7GTLlh+3xHar3mdA1m9UX1c2KoBB5V1tC/D1jKPFMx0hM/IOPP1WmK8/psKX/EWQlBrdLsagKML63iw2Wk8MDKqC6IWBF0Y+ZSjwbz0Ghj+fwjJ6OawA5OYZlfOFpIzl4wITdJL9C21BWXkfZqO8ce4pnips6iiVOAUqsx5Fb09D0yOmXChwZ8m4Dj6zqr+RaqpijQcKBWWtz+C/cYTkCkKZlZUYB8PbzTBBZwFQtYBUIgpX+IdxDirrr4vYjl/4HGHMqLOq4FX0AAAAASUVORK5CYII=';
