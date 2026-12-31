'use strict'
// Keep help-only paragraphs out of the sign-in page, the demo and the iOS bundle.
// Control names still come from the app. The columns use the same language order.
const text={
 ...require('./ios/Sweep.swiftpm/SweepText.json'),
 "Browser notices are off by default. Enable them in {0} on each device. On iPhone or iPad, add Sweep to the Home Screen from Safari and open it there. The native app does not receive these notices. Keep Sweep open on screen during cleaning. Notices can arrive late or be missed.":[
  "Les notifications du navigateur sont désactivées par défaut. Activez-les dans {0} sur chaque appareil. Sur iPhone ou iPad, ajoutez Sweep à l’écran d’accueil depuis Safari et ouvrez-le à partir de cette icône. L’application native ne reçoit pas ces notifications. Gardez Sweep à l’écran pendant le nettoyage. Les notifications peuvent arriver en retard ou se perdre.",
  "Las notificaciones del navegador están desactivadas de forma predeterminada. Actívalas en {0} en cada dispositivo. En iPhone o iPad, añade Sweep a la pantalla de inicio desde Safari y ábrelo desde allí. La aplicación nativa no recibe estas notificaciones. Mantén Sweep en pantalla durante la limpieza. Las notificaciones pueden llegar tarde o perderse.",
  "Browserbenachrichtigungen sind standardmäßig ausgeschaltet. Aktivieren Sie sie unter {0} auf jedem Gerät. Fügen Sie Sweep auf dem iPhone oder iPad in Safari zum Home-Bildschirm hinzu und öffnen Sie es von dort aus. Die native App empfängt diese Benachrichtigungen nicht. Lassen Sie Sweep während der Reinigung auf dem Bildschirm geöffnet. Benachrichtigungen können verspätet eintreffen oder ausbleiben.",
  "ब्राउज़र की सूचनाएँ शुरू में बंद होती हैं। हर डिवाइस पर {0} में उन्हें चालू करें। iPhone या iPad पर Safari से Sweep को होम स्क्रीन पर जोड़ें और वहीं से खोलें। ऐप को ये सूचनाएँ नहीं मिलतीं। सफ़ाई के दौरान Sweep स्क्रीन पर खुला रखें। सूचनाएँ देर से आ सकती हैं या छूट सकती हैं।",
  "બ્રાઉઝરની સૂચનાઓ શરૂઆતમાં બંધ હોય છે. દરેક ઉપકરણ પર {0} માં સૂચનાઓ ચાલુ કરો. iPhone કે iPad પર Safari માંથી Sweep ને હોમ સ્ક્રીન પર ઉમેરો અને ત્યાંથી ખોલો. ઍપમાં આ સૂચનાઓ મળતી નથી. સફાઈ દરમિયાન Sweep સ્ક્રીન પર ખુલ્લી રાખો. સૂચનાઓ મોડી મળી શકે છે અથવા ચૂકી જવાય એવું બની શકે છે."
 ],
 "Check the Cube in person, even if Sweep shows an acknowledgement.":[
  "Vérifiez le Cube sur place, même si Sweep affiche un accusé de réception.",
  "Comprueba el Cube en persona aunque Sweep muestre un acuse de recibo.",
  "Sehen Sie direkt beim Cube nach, auch wenn Sweep den Empfang des Befehls bestätigt.",
  "Sweep में आदेश मिलने की पुष्टि दिखे तब भी खुद जाकर Cube जाँचें।",
  "Sweep માં આદેશ મળ્યાની પુષ્ટિ દેખાય તો પણ જાતે જઈને Cube તપાસો."
 ],
 "Check the selected account and Cube. Wait for a fresh floor reading, then open {0}. Keep Sweep open during cleaning. A run can go unrecorded while the server sleeps.":[
  "Vérifiez le compte et le Cube sélectionnés. Attendez un nouveau relevé de l’étage, puis ouvrez {0}. Gardez Sweep ouvert pendant le nettoyage. Un passage peut manquer si le serveur était en veille.",
  "Comprueba la cuenta y el Cube seleccionados. Espera una nueva lectura de la planta y abre {0}. Mantén Sweep abierto durante la limpieza. Si el servidor está inactivo, puede que no se registre una limpieza.",
  "Prüfen Sie das ausgewählte Konto und den Cube. Warten Sie auf neue Daten zur Etage und öffnen Sie dann {0}. Lassen Sie Sweep während der Reinigung geöffnet. Im Ruhezustand des Servers können ganze Fahrten fehlen.",
  "चुना हुआ खाता और Cube जाँचें। मंज़िल की नई रीडिंग आने पर {0} खोलें। सफ़ाई के दौरान Sweep खुला रखें। सर्वर निष्क्रिय होने पर पूरी सफ़ाई का रिकॉर्ड छूट सकता है।",
  "પસંદ કરેલું એકાઉન્ટ અને Cube તપાસો. માળનું નવું રીડિંગ મળે ત્યારે {0} ખોલો. સફાઈ દરમિયાન Sweep ખુલ્લી રાખો. સર્વર નિષ્ક્રિય હોય ત્યારે આખી સફાઈની નોંધ ચૂકી જવાય એવું બની શકે છે."
 ],
 "Controls depend on your role and the service settings. Ask the owner to check {0}. Only the owner can edit the map. With {1}, you can still request {2} when remote controls are enabled.":[
  "Les commandes dépendent de votre rôle et des réglages du service. Demandez au propriétaire de vérifier {0}. Lui seul peut modifier le plan. Avec {1}, vous pouvez tout de même demander {2} si les commandes à distance sont activées.",
  "Los controles dependen de tu función y de la configuración del servicio. Pide al propietario que revise {0}. Solo el propietario puede editar el mapa. Con {1} aún puedes usar {2} si el control remoto está activado.",
  "Die Bedienmöglichkeiten hängen von Ihrer Rolle und den Diensteinstellungen ab. Bitten Sie den Inhaber, {0} zu prüfen. Nur der Inhaber darf die Karte bearbeiten. Auch mit {1} können Sie bei aktivierter Fernsteuerung {2} anfordern.",
  "कंट्रोल आपकी भूमिका और सेवा की सेटिंग पर निर्भर हैं। मालिक से {0} जाँचने को कहें। सिर्फ़ मालिक ही नक्शा बदल सकता है। {1} की अनुमति के साथ भी रिमोट कंट्रोल चालू होने पर आप {2} का अनुरोध भेज सकते हैं।",
  "કંટ્રોલ તમારી ભૂમિકા અને સેવાના સેટિંગ પર આધાર રાખે છે. માલિકને {0} તપાસવા કહો. ફક્ત માલિક જ નકશો બદલી શકે છે. {1} ની છૂટ હોય તો પણ રિમોટ કંટ્રોલ ચાલુ હોય ત્યારે તમે {2} માટે વિનંતી મોકલી શકો છો."
 ],
 "Finish any room edit and wait for the Cube to confirm the floor. Choose 3D to rotate the map. Wall heights are illustrative. Set restricted areas in the Yeedi app. A divider in Sweep only changes your view.":[
  "Terminez la modification de la pièce et attendez que le Cube confirme l’étage. Choisissez 3D pour faire pivoter le plan. La hauteur des murs est indicative. Définissez les zones interdites dans l’application Yeedi. Une séparation dans Sweep modifie uniquement l’affichage.",
  "Termina de editar la sala y espera a que el Cube confirme la planta. Elige 3D para girar el mapa. La altura de las paredes es ilustrativa. Configura las zonas restringidas en la aplicación Yeedi. Una división en Sweep solo cambia la vista.",
  "Schließen Sie die Raumbearbeitung ab und warten Sie, bis der Cube die Etage bestätigt. Wählen Sie 3D, um die Karte zu drehen. Die Wandhöhen dienen der Veranschaulichung. Legen Sie Sperrbereiche in der Yeedi-App fest. Eine Trennlinie in Sweep ändert nur die Ansicht.",
  "कमरे में बदलाव पूरे करें और Cube से मंज़िल की पुष्टि होने दें। नक्शा घुमाने के लिए 3D चुनें। दीवारों की ऊँचाई सिर्फ़ समझाने के लिए है। प्रतिबंधित क्षेत्र Yeedi ऐप में तय करें। Sweep में विभाजन रेखा से सिर्फ़ नक्शे का दृश्य बदलता है।",
  "રૂમના ફેરફારો પૂરા કરો અને Cube માળની પુષ્ટિ કરે ત્યાં સુધી રાહ જુઓ. નકશો ફેરવવા 3D પસંદ કરો. દીવાલોની ઊંચાઈ ફક્ત સમજાવવા માટે છે. પ્રતિબંધિત વિસ્તાર Yeedi ઍપમાં નક્કી કરો. Sweep માં વિભાજન રેખાથી ફક્ત નકશાનો દેખાવ બદલાય છે."
 ],
 "For your own home, you need a Yeedi Cube, a Yeedi account and an invitation to Sweep.":[
  "Pour votre logement, il vous faut un Yeedi Cube, un compte Yeedi et une invitation à Sweep.",
  "Para tu propia casa necesitas un Yeedi Cube, una cuenta de Yeedi y una invitación a Sweep.",
  "Für Ihre Wohnung brauchen Sie einen Yeedi Cube, ein Yeedi-Konto und eine Einladung zu Sweep.",
  "अपने घर के लिए आपको Yeedi Cube, Yeedi खाता और Sweep का आमंत्रण चाहिए।",
  "તમારા ઘર માટે તમને Yeedi Cube, Yeedi એકાઉન્ટ અને Sweep નું આમંત્રણ જોઈએ."
 ],
 "How do I know the Cube has stopped?":[
  "Comment savoir si le Cube s’est arrêté ?",
  "¿Cómo sé si el Cube se ha detenido?",
  "Woher weiß ich, ob der Cube angehalten hat?",
  "कैसे पता चलेगा कि Cube रुक गया है?",
  "Cube અટકી ગયો છે તેની ખાતરી કેવી રીતે કરું?"
 ],
 "How do I use 3D and plan rooms?":[
  "Comment utiliser la 3D et choisir les pièces à nettoyer ?",
  "¿Cómo uso la vista 3D y elijo las salas?",
  "Wie nutze ich die 3D-Ansicht und plane Räume?",
  "3D कैसे देखें और कमरे कैसे चुनें?",
  "3D કેવી રીતે જોઉં અને રૂમ કેવી રીતે પસંદ કરું?"
 ],
 "In the iPhone or iPad app, use {0} on the map to reach {1}. Change {2} in the map menu. Room names stay as you entered them.":[
  "Dans l’application pour iPhone ou iPad, choisissez {0} sur le plan pour accéder à {1}. Modifiez le réglage {2} dans le menu du plan. Les noms de pièces restent tels que vous les avez saisis.",
  "En la aplicación para iPhone o iPad, elige {0} en el mapa para acceder a {1}. Cambia el ajuste {2} en el menú del mapa. Los nombres de las salas se conservan tal como los escribiste.",
  "Wählen Sie in der iPhone- oder iPad-App auf der Karte {0}, um zu {1} zu gelangen. Ändern Sie im Kartenmenü die Einstellung {2}. Raumnamen bleiben so, wie Sie sie eingegeben haben.",
  "iPhone या iPad ऐप में {1} तक पहुँचने के लिए नक्शे पर {0} चुनें। नक्शे के मेन्यू में {2} बदलें। कमरों के नाम वैसे ही रहेंगे जैसे आपने लिखे थे।",
  "iPhone કે iPad ઍપમાં {1} પર જવા નકશા પર {0} પસંદ કરો. નકશાના મેનુમાં {2} બદલો. રૂમનાં નામ તમે લખ્યાં હતાં એવાં જ રહેશે."
 ],
 "People you invite sign in with their own Yeedi accounts. They can only see Cubes already available to them in Yeedi. Sweep sends no invitation email.":[
  "Chaque personne invitée utilise son propre compte Yeedi et ne voit que les Cube auxquels elle a déjà accès dans Yeedi. Sweep n’envoie pas d’invitation par e-mail.",
  "Las personas invitadas acceden con su propia cuenta de Yeedi. Solo ven los Cube a los que ya tienen acceso en Yeedi. Sweep no envía invitaciones por correo.",
  "Eingeladene Personen melden sich mit ihrem eigenen Yeedi-Konto an. Sie sehen nur die Geräte, auf die sie schon in Yeedi Zugriff haben. Sweep versendet keine Einladungen per E-Mail.",
  "जिन्हें आप आमंत्रित करते हैं वे अपने Yeedi खाते से साइन इन करते हैं। उन्हें सिर्फ़ वही Cube दिखते हैं जिनका ऐक्सेस उन्हें पहले से Yeedi में मिला है। Sweep आमंत्रण का ईमेल नहीं भेजता।",
  "તમે જેમને આમંત્રણ આપો તે પોતાના Yeedi એકાઉન્ટથી સાઇન ઇન કરે છે. તેમને ફક્ત એવા Cube દેખાય છે જેનો ઍક્સેસ Yeedi માં પહેલેથી મળેલો છે. Sweep આમંત્રણનો ઈમેલ મોકલતી નથી."
 ],
 "Open {0} and choose {1} where available. Each floor holds up to 30 runs and up to 6 recent recordings. Sweep leaves gaps when positions are missing or too far apart. On long runs it saves fewer points. The path shows reported positions on the current map. Coverage is an estimate and cannot prove that an area is clean.":[
  "Ouvrez {0} et choisissez {1} si cette option est disponible. Chaque étage conserve jusqu’à 30 passages, dont 6 enregistrements récents au maximum. Le tracé s’interrompt si des positions manquent ou sont trop éloignées. Pour les longs nettoyages, Sweep enregistre moins de points. Le tracé situe les positions signalées sur le plan actuel. La surface estimée ne garantit pas la propreté des lieux.",
  "Abre {0} y elige {1} cuando esté disponible. Cada planta guarda hasta 30 limpiezas y hasta 6 grabaciones recientes. El trazado se interrumpe si faltan posiciones o están muy separadas. En las limpiezas largas, Sweep guarda menos puntos. El recorrido muestra las posiciones comunicadas sobre el mapa actual. La cobertura estimada no garantiza que una zona esté limpia.",
  "Öffnen Sie {0} und wählen Sie, falls verfügbar, {1}. Pro Etage gibt es bis zu 30 Fahrten und bis zu 6 aktuelle Aufzeichnungen. Die Linie hat Lücken, wenn Positionen fehlen oder zu weit auseinanderliegen. Bei langen Reinigungen speichert Sweep weniger Punkte. Der Weg zeigt gemeldete Positionen auf der aktuellen Karte. Die geschätzte Abdeckung belegt nicht, dass eine Fläche sauber ist.",
  "{0} खोलें और जहाँ उपलब्ध हो, {1} चुनें। हर मंज़िल के लिए अधिकतम 30 सफ़ाइयों का इतिहास और हाल की अधिकतम 6 रिकॉर्डिंग रहती हैं। जब जगह की जानकारी नहीं मिलती या दो बिंदु बहुत दूर होते हैं, तो रास्ते की रेखा टूट जाती है। लंबी सफ़ाई के दौरान Sweep कम बिंदु सहेजता है। मौजूदा नक्शे पर Cube की बताई जगहें दिखती हैं। क्षेत्र का अनुमान इस बात की गारंटी नहीं है कि वह जगह साफ़ है।",
  "{0} ખોલો અને જ્યાં ઉપલબ્ધ હોય ત્યાં {1} પસંદ કરો. દરેક માળ માટે વધુમાં વધુ 30 સફાઈનો ઇતિહાસ અને તાજેતરનાં વધુમાં વધુ 6 રેકૉર્ડિંગ રહે છે. સ્થાનની માહિતી ન મળે અથવા બે બિંદુ બહુ દૂર હોય ત્યારે માર્ગની રેખા તૂટી જાય છે. લાંબી સફાઈ દરમિયાન Sweep ઓછાં બિંદુ સાચવે છે. હાલના નકશા પર Cube એ જણાવેલાં સ્થાન દેખાય છે. વિસ્તારના અંદાજ પરથી એ જગ્યાની સ્વચ્છતાની ખાતરી થતી નથી."
 ],
 "To explore a sample home without signing in, open {0} and choose {1}. You need internet access to load the demo. No real Cube moves.":[
  "Pour explorer un logement fictif sans vous connecter à un compte, ouvrez {0} et choisissez {1}. Le chargement de la démo nécessite Internet. Aucun Cube réel ne bouge.",
  "Para explorar una casa de muestra sin iniciar sesión, abre {0} y elige {1}. Necesitas internet para cargar la demo. No se mueve ningún Cube real.",
  "Öffnen Sie {0} und wählen Sie {1}, um die Beispielwohnung ohne Anmeldung zu erkunden. Zum Laden der Demo brauchen Sie Internet. Kein echter Cube bewegt sich.",
  "बिना साइन इन किए एक काल्पनिक घर देखने के लिए {0} खोलें और {1} चुनें। डेमो लोड करने के लिए इंटरनेट चाहिए। कोई असली Cube नहीं चलेगा।",
  "સાઇન ઇન કર્યા વિના એક કાલ્પનિક ઘર જોવા માટે {0} ખોલો અને {1} પસંદ કરો. ડેમો લોડ કરવા ઇન્ટરનેટ જોઈએ. કોઈ અસલી Cube ખસશે નહીં."
 ],
 "Unlock your phone, open Sweep, sign in and select the Cube. A room shortcut opens a plan. You must review and start the cleaning yourself. If a stop is uncertain, check the Cube immediately.":[
  "Déverrouillez votre téléphone, ouvrez Sweep, connectez-vous et sélectionnez le Cube. Le raccourci d’une pièce ouvre un plan. Vous devez vérifier et lancer vous-même le nettoyage. En cas de doute sur l’arrêt, vérifiez le Cube immédiatement.",
  "Desbloquea el teléfono, abre Sweep, inicia sesión y elige el Cube. El atajo de una sala abre un plan. Tienes que revisarlo e iniciar la limpieza tú mismo. Si dudas de que se haya detenido, comprueba el Cube de inmediato.",
  "Entsperren Sie Ihr Telefon, öffnen Sie Sweep, melden Sie sich an und wählen Sie den Cube. Ein Raumkurzbefehl öffnet einen Plan. Prüfen und starten Sie die Reinigung selbst. Wenn der Stopp unsicher ist, sehen Sie sofort beim Cube nach.",
  "फ़ोन अनलॉक करें, Sweep खोलें, साइन इन करें और Cube चुनें। कमरे का शॉर्टकट एक योजना खोलता है। आपको खुद योजना जाँचकर सफ़ाई शुरू करनी होगी। अगर रुकने की पुष्टि नहीं हुई है, तो Cube तुरंत जाँचें।",
  "ફોન અનલૉક કરો, Sweep ખોલો, સાઇન ઇન કરો અને Cube પસંદ કરો. રૂમનો શૉર્ટકટ એક યોજના ખોલે છે. તમારે જાતે યોજના તપાસીને સફાઈ શરૂ કરવી પડશે. અટકવાની ખાતરી ન હોય તો તરત જ Cube તપાસો."
 ],
 "When the owner opens them, Sweep also reads the Cube’s own settings, schedules and cleaning log from Yeedi. It shows them and does not store them. Changes are saved on the Cube.":[
  "Quand le propriétaire les ouvre, Sweep lit aussi chez Yeedi les réglages, les programmes et le journal de nettoyage du Cube. Sweep les affiche sans les conserver. Les modifications sont enregistrées sur le Cube.",
  "Cuando el propietario los abre, Sweep también lee de Yeedi los ajustes, los horarios y el registro de limpieza del Cube. Los muestra y no los guarda. Los cambios se guardan en el Cube.",
  "Wenn der Besitzer sie öffnet, liest Sweep auch die Einstellungen, Zeitpläne und das Reinigungsprotokoll des Cube von Yeedi. Sweep zeigt sie an und speichert sie nicht. Änderungen werden im Cube gespeichert.",
  "जब मालिक इन्हें खोलता है, तो Sweep Yeedi से Cube की अपनी सेटिंग, शेड्यूल और सफ़ाई का लॉग भी पढ़ता है। Sweep इन्हें सिर्फ़ दिखाता है, सेव नहीं करता। बदलाव Cube में सेव होते हैं।",
  "માલિક આ ખોલે ત્યારે Sweep Yeedi પાસેથી Cubeનાં પોતાનાં સેટિંગ, શેડ્યૂલ અને સફાઈનો લૉગ પણ વાંચે છે. Sweep તે ફક્ત બતાવે છે, સાચવતું નથી. ફેરફારો Cubeમાં સચવાય છે."
 ],
 "Why are some controls missing?":[
  "Pourquoi certaines commandes manquent-elles ?",
  "¿Por qué faltan algunos controles?",
  "Warum fehlen einige Bedienelemente?",
  "कुछ कंट्रोल क्यों नहीं दिखते?",
  "અમુક કંટ્રોલ કેમ દેખાતા નથી?"
 ],
 "Why can’t I replay every cleaning?":[
  "Pourquoi certaines relectures sont-elles indisponibles ?",
  "¿Por qué no puedo reproducir todas las limpiezas?",
  "Warum kann ich nicht jede Reinigung wiedergeben?",
  "हर सफ़ाई फिर से क्यों नहीं देख सकते?",
  "દરેક સફાઈ ફરી કેમ જોઈ શકાતી નથી?"
 ],
 "It also remembers when your Cube last moved, so that it can tell you how to stop it.":[
  "Il retient aussi quand votre Cube a bougé pour la dernière fois, afin de pouvoir vous dire comment l’arrêter.",
  "También recuerda cuándo se movió tu Cube por última vez, para poder decirte cómo detenerlo.",
  "Er merkt sich auch, wann sich der Cube zuletzt bewegt hat, um sagen zu können, wie er anhält.",
  "यह भी याद रखता है कि आपका Cube आखिरी बार कब चला था, ताकि बता सके कि उसे कैसे रोकें।",
  "તે એ પણ યાદ રાખે છે કે તમારો Cube છેલ્લે ક્યારે ચાલ્યો હતો, જેથી તેને કેવી રીતે રોકવો તે કહી શકે."
 ],
 "Why didn’t I get a browser notice?":[
  "Pourquoi n’ai-je pas reçu de notification du navigateur ?",
  "¿Por qué no recibí una notificación del navegador?",
  "Warum habe ich keine Browserbenachrichtigung erhalten?",
  "ब्राउज़र की सूचना क्यों नहीं मिली?",
  "બ્રાઉઝરની સૂચના કેમ ન મળી?"
 ],
 "Why didn’t a Siri shortcut work?":[
  "Pourquoi mon raccourci Siri n’a-t-il pas fonctionné ?",
  "¿Por qué no funcionó un atajo de Siri?",
  "Warum hat mein Siri-Kurzbefehl nicht funktioniert?",
  "Siri का शॉर्टकट क्यों नहीं चला?",
  "Siri નો શૉર્ટકટ કેમ ન ચાલ્યો?"
 ],
 "Why is my iPhone widget out of date?":[
  "Pourquoi le widget de mon iPhone n’est-il pas à jour ?",
  "¿Por qué mi widget del iPhone está desactualizado?",
  "Warum ist mein iPhone-Widget nicht aktuell?",
  "मेरे iPhone के विजेट में पुरानी जानकारी क्यों है?",
  "મારા iPhone ના વિજેટમાં જૂની માહિતી કેમ દેખાય છે?"
 ],
 "iOS decides when widgets refresh. Check the time and reopen Sweep. In the map menu, turn off {0} to stop sharing readings with the Lock Screen. The last reading may remain visible until the next refresh.":[
  "iOS décide quand les widgets s’actualisent. Vérifiez l’heure et rouvrez Sweep. Dans le menu du plan, désactivez {0} pour ne plus partager les relevés avec l’écran verrouillé. Le dernier relevé peut rester visible jusqu’à la prochaine actualisation.",
  "iOS decide cuándo se actualizan los widgets. Comprueba la hora y vuelve a abrir Sweep. En el menú del mapa, desactiva {0} para dejar de compartir lecturas con la pantalla de bloqueo. La última lectura puede seguir visible hasta la próxima actualización.",
  "iOS entscheidet, wann Widgets aktualisiert werden. Prüfen Sie die Uhrzeit und öffnen Sie Sweep erneut. Deaktivieren Sie im Kartenmenü {0}, um keine Messwerte mehr auf dem Sperrbildschirm zu teilen. Der letzte Messwert kann bis zur nächsten Aktualisierung sichtbar bleiben.",
  "विजेट कब अपडेट होंगे यह iOS तय करता है। समय जाँचें और Sweep फिर खोलें। लॉक स्क्रीन पर रीडिंग साझा करना बंद करने के लिए नक्शे के मेन्यू में {0} बंद करें। अगला अपडेट होने तक आखिरी रीडिंग दिख सकती है।",
  "વિજેટ ક્યારે અપડેટ થશે તે iOS નક્કી કરે છે. સમય તપાસો અને Sweep ફરી ખોલો. લૉક સ્ક્રીન પર રીડિંગ શેર કરવાનું બંધ કરવા નકશાના મેનુમાં {0} બંધ કરો. આગલા અપડેટ સુધી છેલ્લું રીડિંગ દેખાઈ શકે છે."
 ],
 "{0} suggests rooms from past runs. Compare them in {1}. A preview sends no command. If you start a room cleaning, the Cube uses its original rooms and chooses its own path.":[
  "{0} suggère des pièces d’après les passages précédents. Comparez-les dans {1}. L’aperçu n’envoie aucune commande. Si vous lancez le nettoyage de pièces, le Cube utilise ses pièces d’origine et choisit son chemin.",
  "{0} sugiere salas según las limpiezas anteriores. Compáralas en {1}. La vista previa no envía órdenes. Si inicias una limpieza de salas, el Cube usa sus salas originales y elige su recorrido.",
  "{0} schlägt anhand früherer Fahrten Räume vor. Vergleichen Sie sie unter {1}. Die Vorschau sendet keinen Befehl. Wenn Sie die Raumreinigung starten, verwendet der Cube seine ursprünglichen Räume und wählt den Weg selbst.",
  "{0} में पिछली सफ़ाइयों के आधार पर कमरे सुझाए जाते हैं। {1} में उनकी तुलना करें। प्रीव्यू से कोई आदेश नहीं जाता। कमरों की सफ़ाई शुरू करने पर Cube अपने मूल कमरों के हिसाब से खुद रास्ता चुनता है।",
  "{0} માં અગાઉની સફાઈના આધારે રૂમ સૂચવાય છે. {1} માં તેમની સરખામણી કરો. પૂર્વાવલોકનથી કોઈ આદેશ જતો નથી. રૂમની સફાઈ શરૂ કરો ત્યારે Cube તેના મૂળ રૂમ પ્રમાણે માર્ગ જાતે પસંદ કરે છે."
 ]
}
const languages=['en','fr','es','de','hi','gu']
function publicLanguage(headers){
 for(const part of (headers.cookie||'').split(';')){
  const value=part.trim().match(/^sweepLang=([a-z]{2})$/)?.[1]
  if(languages.includes(value))return value
 }
 let choice='en',best=0
 for(const tag of (headers['accept-language']||'').toLowerCase().split(',')){
  const match=tag.trim().match(/^([a-z]{2})(?:-[a-z0-9]{1,8})*(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/)
  if(!match||!languages.includes(match[1]))continue
  const weight=Number(match[2]??1)
  if(weight>best){choice=match[1];best=weight}
 }
 return choice
}
// Standalone HTML only. Do not load the app or read a session on these routes.
function publicPageRequest(method,url){
 return (method==='GET'||method==='HEAD')&&['/privacy','/support','/about'].includes(url)
}
const policy="default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
const aboutPolicy=policy+"; script-src 'unsafe-inline'; connect-src 'self'; worker-src blob:; img-src data:"
// Use the app's colour declarations, including the system dark-mode overrides.
// Do not import the editor's layout or scripts into the public documents.
const studio=require('./studio.cjs').source(require.resolve('./studio.html'))
const colours=studio.match(/:root\{color-scheme:[\s\S]+?\}\}/)[0]
const style=`
${colours}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font:100%/1.55 system-ui,-apple-system,sans-serif;overflow-wrap:anywhere}
a{color:var(--link);text-underline-offset:.18em}
a:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid var(--link);outline-offset:3px}
header{background:var(--paper);border-bottom:1px solid var(--line)}
nav,main,footer{max-width:48rem;margin-inline:auto;padding-inline:clamp(1rem,5vw,2.5rem)}
nav{display:flex;flex-wrap:wrap;align-items:center;gap:0 1rem;padding-block:.5rem}
nav a,footer a,.contact{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
nav a{text-decoration:none}
nav a[aria-current]{box-shadow:inset 0 -3px var(--link);color:var(--ink)}
.logo{gap:.36rem;font-size:1.35rem;letter-spacing:-.045em;font-weight:750;color:var(--ink);margin-right:auto}
.logo svg{width:1.1em;flex:none;color:var(--link)}
h1,h2,summary{line-height:1.2;text-wrap:balance}
h1{font-size:clamp(2rem,7vw,3.2rem);letter-spacing:-.05em;margin:1.8rem 0 .6rem}
h2{font-size:1.25rem;letter-spacing:-.025em;margin:0 0 .7rem}
p{margin:.45rem 0 0}
.lead,footer{color:var(--muted)}
.lead{font-size:1.1rem;margin-bottom:1.65rem}
section,details{border-top:1px solid var(--line);padding:1.25rem 0}
ol{margin:.5rem 0 0;padding-left:1.45rem}
li{padding-left:.3rem;margin-block:.4rem}
li::marker{color:var(--link);font-weight:700}
details{padding:0}
summary{color:var(--link);cursor:pointer;font-weight:650;padding:1rem 0;min-height:44px}
details p{margin-top:0;padding-bottom:1.25rem}
#delete{background:var(--paper);border:1px solid var(--line);padding:1.25rem;border-radius:1rem;margin-bottom:1.3rem;scroll-margin-top:1rem}
footer{border-top:1px solid var(--line);font-size:.94rem;padding-block:1rem 2rem}
`
const aboutStyle=`
.about{min-height:100svh;display:flex;flex-direction:column;
 background:radial-gradient(var(--grid) 1px,transparent 1.2px) center/18px 18px,var(--page)}
.about button{font:inherit;cursor:pointer}
.about #demoDialog>button{min-height:44px;color:var(--link);background:var(--tint);border:none;border-radius:14px;padding:0 14px}
.about #demoError{color:var(--bad);width:100%;margin:0}
.about :is(nav,main,footer){width:100%;max-width:74rem}
.about nav{font-size:.94rem}
.about main{margin-block:auto;display:grid;grid-template-columns:1fr 1.04fr;
 grid-template-areas:"copy floor" "actions floor" "needs floor";gap:1.4rem 3%;align-items:center;padding-block:3rem}
.about h1{font-size:clamp(2.6rem,5.3vw,4.45rem);line-height:1.03;letter-spacing:-.058em;margin:0}
.about .copy{grid-area:copy;align-self:end}
.about .lead{font-size:clamp(1.08rem,1.6vw,1.26rem);line-height:1.45;margin:1.1rem 0 0;max-width:39ch;text-wrap:pretty}
.about .actions{grid-area:actions;display:flex;align-items:center;gap:.75rem;flex-wrap:wrap}
.about .actions :is(a,button){display:inline-flex;min-height:50px;padding:.7rem 1.45rem;align-items:center;
 gap:.65rem;font-weight:650;text-decoration:none;border-radius:1rem;background:var(--paper);border:1px solid var(--line)}
.about .actions .demo{color:var(--on-brand);background:var(--brand);border-color:var(--brand);box-shadow:var(--low)}
.about .demo:hover{box-shadow:var(--high)}
.about .actions a:hover{text-decoration:underline}
.about .needs{grid-area:needs;align-self:start;margin:0;max-width:46ch;line-height:1.45;font-size:.97rem;color:var(--muted)}
.about .floor{grid-area:floor;width:100%;max-height:63svh;filter:drop-shadow(0 10px 14px var(--grid))}
.about .floor text{font:bold 16px system-ui,sans-serif;text-anchor:middle;fill:var(--ink)}
.about footer{border:0;text-align:center;padding-block:1rem 1.6rem;font-size:.9rem}
.about:lang(hi) h1,.about:lang(gu) h1{letter-spacing:0;line-height:1.24}
@media(max-width:760px){
 .about main{grid-template-columns:1fr;grid-template-areas:"copy" "floor" "actions" "needs";text-align:center;
  padding-block:clamp(.7rem,3vh,2rem);gap:clamp(.6rem,2.1vh,1.3rem);justify-items:center}
 .about h1{font-size:clamp(2rem,9vw,3rem);max-width:17ch;margin-inline:auto}
 .about .lead,.about .needs{margin-inline:auto}
 .about .lead{margin-top:.7rem;font-size:1rem}
 .about .floor{height:clamp(9rem,29svh,19rem)}
 .about .actions{justify-content:center}
 .about .actions :is(a,button){padding:.55rem 1.15rem;min-height:46px}
 .about .needs{font-size:.92rem}
 .about footer{font-size:.83rem;line-height:1.4;padding-block:.5rem 1rem}
}
@media(max-width:480px){
 .about nav{padding-block:.2rem;gap:.75rem;font-size:.86rem}
 .about .logo{font-size:1.22rem}
}
@media(max-width:360px){
 .about .actions{gap:.5rem}
 .about .actions :is(a,button){font-size:.93rem;padding-inline:.8rem;gap:.35rem}
}
@media(max-width:760px) and (max-height:710px){
 .about main{padding-block:.6rem;gap:.65rem}
 .about h1{font-size:1.88rem}
 .about .lead,.about .needs{font-size:.875rem;line-height:1.36}
 .about .floor{height:26svh;min-height:7rem}
 .about footer{font-size:.78rem;padding-block:.3rem .6rem}
}
@media(min-width:520px) and (max-height:600px){
 .about nav{min-height:44px;padding-block:0;font-size:.85rem}
 .about main{display:grid;grid-template-columns:1.6fr 1fr;grid-template-areas:"copy floor" "actions floor" "needs floor";
  gap:.5rem 2%;padding-block:.5rem;text-align:left;justify-items:start}
 .about h1{max-width:none;font-size:clamp(1.45rem,3.65vw,2rem);margin:0}
 .about .lead,.about .needs{font-size:.875rem;line-height:1.34;max-width:none;margin:0}
 .about .lead{margin-top:.4rem}
 .about .floor{height:51svh}
 .about .actions :is(a,button){min-height:44px;padding:.46rem .85rem;font-size:.92rem}
 .about footer{font-size:.78rem;line-height:1.3;padding-block:.35rem}
}
`
function documents({supportEmail,archive,render,notices,language='en'}){
 const lang=languages.includes(language)?language:'en'
 const column=languages.indexOf(lang)-1
 // Escape translated text before inserting the page's own tags and links.
 function t(key,...values){
  return (text[key]?.[column]||key).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
   .replace(/\{(\d+)\}/g,(_,i)=>values[i])
 }
 // Only the separately configured PUBLIC address may be printed. No query
 // parameters, whitespace, HTML or mail headers, and no fallback to testEmail.
 const email=typeof supportEmail==='string'&&supportEmail.length<=254&&
  /^[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/i.test(supportEmail)?supportEmail:null
 const contact=email?`<a class="contact" href="mailto:${email}">${email}</a>`:
  '<p>'+t('For this private pilot, reply to your Sweep invitation to reach the person who gave you access.')+'</p>'
 function layout(title,current,content){
  const nav=(path,label)=>`<a href="${path}"${path===current?' aria-current="page"':''}>${label}</a>`
  const landing=current==='/about'
  const launch=landing?require('./web-demo.cjs').launcher()
   .replace('aria-label="Demo · Sample home"','aria-label="'+t('Demo · Sample home')+'"')
   .replace('>Exit demo</button>','>'+t('Exit demo')+'</button>'):''
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Sweep</title><style>${style}${landing?aboutStyle:''}</style></head>
<body${landing?' class="about"':''}><header><nav aria-label="Sweep">
<a class="logo" href="/"><svg aria-hidden="true" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"><path d="M33 5H17A13 13 0 0 0 4 18M3 31h16a13 13 0 0 0 13-13M30 12H18a6 6 0 0 0-6 6m-6 6h12a6 6 0 0 0 6-6"/></svg>Sweep</a>
${landing?'':nav('/about',t('About Sweep'))}${nav('/privacy',t('Privacy'))}${nav('/support',t('Support'))}</nav></header>
<main>${landing?'':'<h1>'+title+'</h1>'}${content}</main>
<footer>${t('Sweep is an unofficial app. It is not affiliated with Yeedi or Ecovacs.')}
${landing?'':'<br><a href="/">'+t('Open Sweep')+'</a>'}</footer>${launch}</body></html>`
 }
 const strong=(...keys)=>'<strong>'+keys.map(key=>t(key)).join(' → ')+'</strong>'
 const privacy=layout(t('Privacy policy'),'/privacy',`
<p class="lead">${t('Sweep uses your Yeedi account to show your Cube, build a floor plan and help you review cleanings.')} <a href="#delete">${t('Delete my Sweep data')}</a></p>

<section><h2>${t('Account and sign-in')}</h2>
<p>${t('The Sweep server receives your email, account country, password and any verification code you enter to sign you in through Yeedi. It uses your account and robot identifiers to keep your maps separate. Sweep does not save your password in a map or remembered sign-in.')}</p>
<p>${t('A secure browser cookie identifies your session for up to 7 days. With {0}, it can also hold an encrypted Yeedi session. Active use can renew it for up to 30 days from sign-in. Signing out ends this session. It leaves saved maps in place.',strong('Stay signed in'))}</p></section>

<section><h2>${t('What the Cube shares')}</h2>
<p>${t('Sweep reads the robot’s status, battery, faults, cleaning settings and positions from Yeedi’s cloud. If you use controls, Sweep sends your requests through that cloud. Readings can continue while a session is active even if you close the page.')} ${t('When the owner opens them, Sweep also reads the Cube’s own settings, schedules and cleaning log from Yeedi. It shows them and does not store them. Changes are saved on the Cube.')}</p>
<p>${t('Sweep keeps floor outlines, room names, your map edits, estimated coverage and up to 30 runs per floor. A run can include its date, duration, area and reported room numbers. For up to 6 of the latest runs per floor, Sweep also keeps the positions the Cube reported, with their times, so that you can replay them. The live five-minute trail stays in memory. The accumulated coverage map can outlast the trail.')} ${t('Sweep also keeps the no-go lines, no-go areas and no-mop areas that the Cube reports.')}</p></section>

<section><h2>${t('Where copies live')}</h2>
<p><strong>${t('On this device.')}</strong> ${t('The browser or iOS app can keep an encrypted backup of the latest floor for each Cube until you replace it, delete it or clear site data. The iOS app also saves your display and welcome preferences until you change them or remove the app.')} ${t('Your browser also remembers the language you choose, in its site data and in a cookie that holds only the language and lasts one year.')} ${t('It also remembers when your Cube last moved, so that it can tell you how to stop it.')}</p>
<p><strong>${t('Optional iPhone widgets.')}</strong> ${t('If enabled, the app shares a protected status, battery reading, timestamps and last-run summary with its widgets on this device. These can appear on the Lock Screen. Turn off Widgets and Live Activity in the map menu, sign out or delete your Sweep data to remove the saved summary. The screen can show the previous view until iOS refreshes it.')}</p>
<p><strong>${t('On the server.')}</strong> ${render?t('Render hosts this pilot. Its temporary disk can be cleared when the service stops.'):t('This Sweep server can retain floor files until deletion.')} ${t('Floor files are encrypted. The operator can decrypt them with the server key.')}</p>
${archive?`<p><strong>${t('Cloud backup is on.')}</strong> ${t('Cloudflare D1 stores encrypted floors and their history until deletion. Sweep can keep recovery copies from up to 14 previous days with activity. Those copies can be older than two weeks. Cloudflare’s own database recovery window is 7 days on its free plan or 30 days on its paid plan.')}</p>`:
 `<p><strong>${t('Cloud backup is off.')}</strong> ${t('This server does not send new backups to Cloudflare D1. A previous host or another browser may still hold copies.')}</p>`}
${notices?`<p><strong>${t('Notices.')}</strong> ${t('They are off until you turn them on for a device. Sweep then stores the address that your browser’s notice service gave it, its keys, your room-name choice, language and the time, encrypted, for up to 5 devices. It also stores what your Cube was last seen doing and which notices were sent. The text goes encrypted through the service of your browser’s maker (Apple, Google, Mozilla or Microsoft), which can see when a notice is sent. It holds no email, account details or map, and room names only if you allow them. Turning notices off or signing out on a device removes that device. {0} removes them all.',strong('Delete my Sweep data'))}</p>
`:''}<p><strong>${t('Service records.')}</strong> ${t('Sweep uses short-lived counters based on account and connection details to limit repeated requests. The counters reset after ten minutes. The household list stores invited email addresses, roles and expiry times. An invitation made in Sweep lasts up to seven days. The owner can remove access earlier. The next list update clears expired addresses. Server-configured access has no automatic expiry.')} ${archive?t('Encrypted sign-out and deletion records have no automatic expiry. They help block old sign-ins and copies.')+' ':''}${t('Hosting providers and Yeedi manage their own service records under their own policies.')}</p></section>

<section id="delete"><h2>${t('Delete your Sweep data')}</h2>
<ol><li>${t('Wait until the Cube is idle. Close other Sweep tabs and sign in to the right account.')}</li>
<li>${t('Open {0}, choose {1}, read the warning and confirm.',strong('Checks'),strong('Delete my Sweep data'))}</li>
<li>${t('Check the result. If deletion fails, your data may still be stored. Contact support if you cannot sign in, no longer have the Cube or see a saved floor return.')}</li></ol>
<p>${t('This requests removal of your Sweep maps, edits, cleaning history and replays. It does not delete your Yeedi account or reset the Cube. Clear site data on your other browsers and remove any map files, images or calendar reminders you saved separately. For an old installation, ask support to check for older copies.')}</p></section>
<section><h2>${t('Privacy questions or deletion help')}</h2>${contact}
<p>${t('Never send a password, verification code or floor plan.')} <a href="/support">${t('Get help with Sweep')}</a></p></section>`)
 const support=layout(t('Sweep support'),'/support',`
<p class="lead">${t('Get help with your Cube, your map or your account. You can read this page without signing in.')}</p>
<section><h2>${t('First time here?')}</h2>
<p>${t('To explore a sample home without signing in, open {0} and choose {1}. You need internet access to load the demo. No real Cube moves.','<a href="/about">'+t('About Sweep')+'</a>',strong('Try demo'))}</p>
<p>${t('For your own home, you need a Yeedi Cube, a Yeedi account and an invitation to Sweep.')}</p>
<p>${t('Set up your Cube in Yeedi first. In Sweep, sign in with the same email and the two-letter country code for that account. Select your Cube if asked. Some controls are available only to the invited owner.')}</p>
<p>${t('In the iPhone or iPad app, use {0} on the map to reach {1}. Change {2} in the map menu. Room names stay as you entered them.',strong('Open controls'),strong('Checks'),strong('Language'))}</p></section>
<details><summary>${t('I can’t sign in')}</summary><p>${t('Check that the email and country match Yeedi. Use the latest verification code. For a forgotten password, reset it with Yeedi. If the account works in Yeedi but Sweep won’t accept it, check your invitation with Sweep support.')}</p></details>
<details><summary>${t('Why are some controls missing?')}</summary>
<p>${t('Controls depend on your role and the service settings. Ask the owner to check {0}. Only the owner can edit the map. With {1}, you can still request {2} when remote controls are enabled.',strong('Checks','Household access'),strong('View only'),strong('Stop'))}</p>
<p>${t('People you invite sign in with their own Yeedi accounts. They can only see Cubes already available to them in Yeedi. Sweep sends no invitation email.')}</p></details>
<details><summary>${t('How do I know the Cube has stopped?')}</summary>
<p>${t('Check the Cube in person, even if Sweep shows an acknowledgement.')} ${t('Use the button on the Cube if it keeps moving.')}</p></details>
<details><summary>${t('Sweep is offline or reconnecting')}</summary><p>${t('Check your internet connection and whether the Cube appears online in Yeedi. Reopen Sweep and let it refresh. If you just sent a command, check the Cube in person before trying again. A missing reply does not mean the command failed.')}</p></details>
<details><summary>${t('The Cube did not start')}</summary><p>${t('Read the status and open {0} to review reported faults. A paused job can still be on the dock. Check the Cube and follow its manual before sending another command.',strong('Checks'))}</p></details>
<details><summary>${t('My map or cleaning history is missing')}</summary><p>${t('Check the selected account and Cube. Wait for a fresh floor reading, then open {0}. Keep Sweep open during cleaning. A run can go unrecorded while the server sleeps.',strong('Checks','Map backups'))}</p></details>
<details><summary>${t('Why can’t I replay every cleaning?')}</summary>
<p>${t('Open {0} and choose {1} where available. Each floor holds up to 30 runs and up to 6 recent recordings. Sweep leaves gaps when positions are missing or too far apart. On long runs it saves fewer points. The path shows reported positions on the current map. Coverage is an estimate and cannot prove that an area is clean.',strong('Checks','Cleaning history'),strong('Replay'))}</p></details>
<details><summary>${t('How do I use 3D and plan rooms?')}</summary>
<p>${t('Finish any room edit and wait for the Cube to confirm the floor. Choose 3D to rotate the map. Wall heights are illustrative. Set restricted areas in the Yeedi app. A divider in Sweep only changes your view.')}</p>
<p>${t('{0} suggests rooms from past runs. Compare them in {1}. A preview sends no command. If you start a room cleaning, the Cube uses its original rooms and chooses its own path.',strong('Today'),strong('Route'))}</p></details>
<details><summary>${t('Why didn’t a Siri shortcut work?')}</summary>
<p>${t('Unlock your phone, open Sweep, sign in and select the Cube. A room shortcut opens a plan. You must review and start the cleaning yourself. If a stop is uncertain, check the Cube immediately.')}</p></details>
<details><summary>${t('Why is my iPhone widget out of date?')}</summary>
<p>${t('iOS decides when widgets refresh. Check the time and reopen Sweep. In the map menu, turn off {0} to stop sharing readings with the Lock Screen. The last reading may remain visible until the next refresh.',strong('Widgets and Live Activity'))}</p></details>
${notices?`<details><summary>${t('Why didn’t I get a browser notice?')}</summary>
<p>${t('Browser notices are off by default. Enable them in {0} on each device. On iPhone or iPad, add Sweep to the Home Screen from Safari and open it there. The native app does not receive these notices. Keep Sweep open on screen during cleaning. Notices can arrive late or be missed.',strong('Checks','Notices'))}</p></details>
`:''}<details><summary>${t('How do I remove my data?')}</summary><p>${t('Once the Cube is idle, open {0}. Signing out alone leaves map backups in place.',strong('Checks','Delete my Sweep data'))} <a href="/privacy#delete">${t('See the deletion steps and limits')}</a>.</p></details>
<section><h2>${t('Contact Sweep')}</h2>${contact}
<p>${t('Tell us your device, iOS or browser version, which step failed and the wording of the error. Leave out passwords, verification codes, addresses, room names, maps and private links.')}</p>
<p>${t('For repairs, warranty service or Yeedi account recovery, use the manufacturer’s official support.')}</p></section>`)
 // A drawing of the four fictional demo rooms. Never use a visitor's map here.
 const about=layout(t('About Sweep'),'/about',`
<div class="copy"><h1>${t('Where did your Cube go?')}</h1>
<p class="lead">${t('Replay a cleaning room by room. See your floor in 3D and plan the next run.')}</p></div>
<svg aria-hidden="true" class="floor" viewBox="0 0 470 365" fill="none">
 <path fill="var(--room-3)" d="M18 39H225V184H18Z"/>
 <path fill="var(--room-2)" d="M225 15H452V184H225Z"/>
 <path fill="var(--room-0)" d="M18 184H225V350H18Z"/>
 <path fill="var(--room-1)" d="M225 184H452V325H225Z"/>
 <path stroke="var(--wall)" stroke-width="6" stroke-linejoin="round" d="M18 39H225V15H452V325H225V350H18ZM225 39V88M225 132V232M225 276V325M18 184H84M134 184H310M360 184H452"/>
 <path stroke="var(--trail)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 9"
 d="M49 317H192V297H49V254H262V299H421V211H335V149H416V52H257V110H186V73H52V151H109V184"/>
 <g fill="var(--casing)" stroke="var(--trail)" stroke-width="4"><circle cx="49" cy="317" r="6"/><circle cx="109" cy="184" r="15"/></g>
 <g fill="var(--trail)"><circle cx="109" cy="184" r="27" opacity=".16"/><circle cx="109" cy="184" r="6"/></g>
 <text x="117" y="116">${t('Bedroom')}</text><text x="335" y="112">${t('Study')}</text>
 <text x="120" y="231">${t('Living room')}</text><text x="342" y="261">${t('Kitchen')}</text>
</svg>
<div class="actions">
 <button id="tryDemo" type="button" class="demo"><svg aria-hidden="true" width="14" height="16" viewBox="0 0 14 16"><path fill="currentColor" d="M1 1L13 8 1 15Z"/></svg>${t('Try demo')}</button>
 <a href="/">${t('Sign in')}</a>
 <p id="demoError" role="alert" hidden>${t('Could not open the demo.')}</p>
</div>
<p class="needs">${t('The demo uses a sample home. For your own home, you’ll need a Yeedi Cube, a Yeedi account and an invitation.')}</p>`)
 return {'/about':about,'/privacy':privacy,'/support':support}
}
module.exports={documents,publicPageRequest,publicLanguage,policy,aboutPolicy}
