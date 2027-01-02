// Brazilian Portuguese texts of the public website: landing pages, login, invitation and error page.
import type {Messages} from "../en"

const site: Messages["site"] = {
    nav: {
        features: "Recursos",
        pricing: "Preços",
        support: "Ajuda",
        downloads: "Downloads",
        dashboard: "Painel",
        login: "Área dos responsáveis"
    },
    header: {
        home: "Página inicial do {app}",
        navigation: "Navegação principal",
        toggle: "Abrir ou fechar o menu",
        logout: "Sair",
        logoutConfirm: "Deseja sair da sua conta?"
    },
    footer: {
        about: "Tempo de tela, regras de apps e tranquilidade para famílias com dispositivos Android, iOS, macOS e Windows.",
        navigation: "Navegação do rodapé"
    },
    openSource: {
        title: "Totalmente open source",
        text: "O {app} é open source: usuários com conhecimento técnico podem inspecionar, personalizar e executar a própria versão do {app}.",
        link: "open source"
    },
    home: {
        seoTitle: "Tempo de tela e controle de apps nos dispositivos dos seus filhos",
        seoDescription:
            "O Saidatela combina um app para crianças no Android, iOS, Windows e macOS com um painel para os responsáveis: limites de tempo de tela sincronizados entre dispositivos, horários permitidos, regras de apps, agendas, modo férias, localização e uma linha do tempo de atividades.",
        hero: {
            eyebrow: "Controle parental para Android, iOS, Windows e macOS",
            titleLead: "Menos tela,",
            titleEmphasis: "mais vida.",
            copy: "O {app} fica de olho nas telas para você ficar de olho nas crianças. Um tempo diário por criança, compartilhado entre todos os celulares e tablets dela, além de horários permitidos, regras de apps e agendas que você configura em um minuto.",
            openDashboard: "Abrir o painel",
            startFree: "Comece grátis",
            seeFeatures: "Veja o que ele faz",
            freePlan: "Grátis para uma criança e um dispositivo",
            noCard: "Sem cartão de crédito",
            offline: "Funciona offline no dispositivo"
        },
        dial: {
            child: "Lucas · hoje",
            left: "restantes de {total}"
        },
        request: {
            title: "Mia pede mais 20 minutos",
            source: "Pela tela de bloqueio",
            approve: "Aprovar",
            deny: "Negar"
        },
        homework: {
            title: "Lição de casa, {time}",
            detail: "Só os apps da escola ficam abertos"
        },
        overview: {
            eyebrow: "Tudo em um só lugar",
            titleLead: "As regras que já estão na sua cabeça,",
            titleEmphasis: "definidas uma vez só.",
            intro: "Todo o controle parental que você precisa, para celulares, tablets e computadores, com um único tempo de tela por criança, não importa quantos dispositivos ela use."
        },
        budget: {
            phone: "Celular",
            tablet: "Tablet",
            together: "Total",
            title: "Um tempo de tela por criança",
            text: "Os limites diários valem para todos os dispositivos da criança. Dê de 10 a 60 minutos extras com um toque, ou responda ao pedido por e-mail."
        },
        hours: {
            title: "Horários permitidos",
            text: "Fora dos horários que você define, os dispositivos ficam totalmente bloqueados, para cada dia da semana. O modo férias flexibiliza as regras entre duas datas e se desliga sozinho."
        },
        apps: {
            title: "Regras de apps",
            text: "Sempre permitir, sempre bloquear ou seguir o tempo de tela. Bloqueie as configurações e a loja de apps, e filtre sites com um DNS seguro."
        },
        location: {
            title: "Onde eles estão?",
            text: "Peça a localização de qualquer dispositivo pareado e veja no mapa, com a precisão e o horário da resposta."
        },
        schedules: {
            homework: "Lição de casa",
            blockAll: "Bloquear tudo",
            title: "Agendas",
            text: "Hora da lição só com apps da escola, ou nada de telas no domingo à noite. Escolha os dias e os horários, e pronto."
        },
        timeline: {
            installed: "Instalou",
            wifi: "Conectou ao Wi-Fi",
            wifiName: "Casa da vovó",
            vpn: "VPN conectada",
            title: "Linha do tempo",
            text: "Novos apps, redes Wi-Fi, VPNs, pausas na proteção e tempo extra, tudo em um só feed por dispositivo."
        },
        pause: {
            code: "Código do responsável · a proteção volta às {time}",
            title: "Pausa com código do responsável",
            text: "Veja o código do responsável atual no painel e digite-o no dispositivo. Funciona mesmo offline, só pode ser usado uma vez, e a proteção sempre volta sozinha após 10 minutos, 1 hora ou 24 horas."
        },
        steps: {
            eyebrow: "Funcionando em minutos",
            title: "Como funciona",
            addTitle: "Adicione seu filho",
            addText: "Entre com sua conta do Google, Microsoft ou Apple e adicione a criança.",
            pairTitle: "Pareie o dispositivo",
            pairText: "Instale o app no(s) dispositivo(s) da criança e escaneie ou digite o QR code mostrado no seu painel.",
            relaxTitle: "Siga com o seu dia",
            relaxText: "As regras valem na hora. Ajuste tudo pelo painel, dê tempo extra ou pause a proteção com um código."
        },
        cta: {
            eyebrow: "Comece grátis",
            titleLead: "Uma criança, um dispositivo,",
            titleEmphasis: "custo zero.",
            titleTail: "Faça upgrade quando a família crescer.",
            create: "Crie sua família",
            compare: "Compare os planos"
        },
        openSource: {
            eyebrow: "Nada a esconder",
            text: "O serviço web e os apps para Android, iOS, macOS e Windows são todos open source. As famílias podem rodar a própria versão do {app} se quiserem.",
            button: "Veja o código no GitHub"
        }
    },
    features: {
        seoTitle: "Recursos",
        seoDescription: "Tudo o que o Saidatela faz em dispositivos Android, iOS, Windows e macOS.",
        eyebrow: "Recursos",
        titleLead: "O que o {app} faz",
        titleEmphasis: "em cada plataforma.",
        titleTail: "",
        intro: "Android, iOS, macOS, Windows... O {app} funciona em todas! Mas alguns recursos não estão disponíveis em certas plataformas, e outros são exclusivos dos planos pagos:",
        feature: "Recurso",
        plans: "Planos",
        yes: "Sim",
        partial: "Parcial",
        no: "Não",
        comparePlans: "Compare os planos",
        startFree: "Comece grátis",
        rows: {
            budget: {
                name: "Tempo de tela diário",
                description: "Um limite por criança, sincronizado em todos os dispositivos. Limites por dia da semana.",
                note: "No iOS, o uso é medido pelos limites do Tempo de Uso, então a precisão é de minutos, não de segundos."
            },
            extraTime: {name: "Tempo extra", description: "Os responsáveis ampliam o tempo de hoje em 10, 20, 30, 45 ou 60 minutos."},
            hours: {name: "Horários permitidos", description: "Fora do horário permitido, o dispositivo fica totalmente bloqueado."},
            holiday: {name: "Modo férias", description: "Limites e horários diferentes entre duas datas, desativado automaticamente depois."},
            appPolicies: {
                name: "Regras de apps: sempre permitir / sempre bloquear",
                description: "Regras por app que passam por cima do tempo de tela ou proíbem um app de vez.",
                note: "No iOS, os apps são escolhidos no dispositivo da criança (a Apple não expõe a identidade dos apps para a web); o resto é gerenciado pelo painel."
            },
            blockSettings: {name: "Bloquear as configurações do sistema", description: "Impede que a criança abra as configurações do sistema.", note: "A API Tempo de Uso da Apple não consegue bloquear o app Ajustes."},
            blockStore: {name: "Bloquear a loja de apps", description: "Impede a instalação de novos apps."},
            nextdns: {
                name: "Integração com NextDNS",
                description: "DNS criptografado pela sua configuração do NextDNS, para filtrar conteúdo.",
                note: "No iOS é instalado um perfil de DNS que precisa ser ativado uma vez nos Ajustes. No macOS, a configuração de DNS é ativada uma vez nos Ajustes do Sistema."
            },
            schedules: {name: "Agendas", description: "Permita só alguns apps, ou bloqueie tudo, em dias da semana e horários definidos."},
            locationSchedules: {name: "Horários por localização", description: "Os dispositivos só podem ser usados dentro de uma área escolhida, em dias da semana e horários definidos. Disponível somente no plano Max."},
            location: {name: "Pedidos de localização", description: "Peça a localização de um dispositivo e veja no mapa.", note: "No Windows e no macOS, os serviços de localização precisam estar ativados."},
            autoLocation: {name: "Localização automática", description: "Os dispositivos informam a localização sozinhos quando se movem, a menos que o modo privacidade esteja ativado."},
            timeline: {name: "Linha do tempo de atividades", description: "Instalações de apps, redes Wi-Fi, conexões VPN, pausas na proteção, tempo extra.", note: "O iOS não informa os apps instalados."},
            tamper: {
                name: "Proteção contra adulteração",
                description: "Administrador do dispositivo, telas de configuração protegidas, proteção contra desinstalação.",
                note: "No iOS, conta com a restrição de remoção de apps do próprio Tempo de Uso. No Windows e no macOS, a criança deve usar uma conta padrão (sem privilégios de administrador)."
            },
            guardianCode: {name: "Códigos do responsável offline", description: "Pause a proteção com um código do painel que muda a cada minuto e é verificado no próprio dispositivo, mesmo sem internet."},
            notifications: {name: "Notificações para a criança", description: "15 e 5 minutos antes de o tempo acabar ou de o dispositivo bloquear. Aviso de tempo extra recebido."},
            aiAdvice: {
                name: "Conselhos de IA",
                description: "Recomendações semanais para cada criança, aplicadas com um clique. Opcional, disponível somente no plano Max.",
                note: "O iOS não informa os apps instalados, então os conselhos se baseiam no tempo de tela e nas atividades."
            },
            mcp: {name: "Servidor MCP", description: "Controle os dispositivos dos seus filhos diretamente pelo ChatGPT, Claude, Grok Bot e outros assistentes de IA."},
            appLock: {name: "Bloqueio do app do painel", description: "Proteja o app do painel instalado com a digital, o reconhecimento facial ou o bloqueio de tela do seu celular ou computador."}
        }
    },
    compare: {
        seoTitle: "Compare apps de controle parental",
        seoDescription: "Como o Saidatela se compara ao Google Family Link, Microsoft Family Safety, Qustodio, Bark e Norton Family.",
        eyebrow: "Comparar",
        titleLead: "Como o {app} se compara",
        titleEmphasis: "a outros controles parentais.",
        intro: "A maioria das famílias começa com o que veio no celular ou no computador, e esbarra nos limites assim que as crianças têm mais de um dispositivo. Veja como o {app} se compara aos apps de controle parental mais populares.",
        footerLabel: "Compare o {app} com",
        footerNavigation: "Comparações",
        vsLead: "{app} vs",
        feature: "Recurso",
        price: "Preço",
        saidatelaPrice: "Grátis para 1 criança e 1 dispositivo. Plus por {plus} ou Max por {max} ao ano.",
        readMore: "Ler a comparação",
        whyTitle: "Por que as famílias escolhem o {app}",
        tableTitle: "Lado a lado",
        moreTitle: "Mais comparações",
        allComparisons: "Todas as comparações",
        startFree: "Comece grátis",
        seeFeatures: "Ver todos os recursos",
        disclaimer: "As informações dos concorrentes vêm dos seus sites públicos e páginas de ajuda em novembro de 2026 e podem mudar. Os nomes dos produtos são marcas registradas dos seus respectivos donos.",
        rows: {
            bonuses: "Bônus de tempo que a criança usa sem pedir",
            locationSchedules: "Horários por localização: uso só em uma área escolhida",
            android: "Celulares e tablets Android",
            ios: "iPhone e iPad",
            windows: "Computadores Windows",
            macos: "Computadores Mac",
            openSource: "Código aberto, pode ser auto-hospedado",
            mcp: "Gerenciar por assistentes de IA (MCP)"
        },
        saidatelaNotes: {locationSchedules: "Plano Max, no Android e iOS."},
        competitors: {
            familyLink: {
                summary: "Grátis, mas a supervisão só funciona em dispositivos Android, Chromebooks e Fitbit.",
                intro: "O Google Family Link é grátis e vem integrado ao Android, por isso é o padrão para muitas famílias. Mas ele para nos dispositivos do próprio Google: iPhones, iPads e computadores que não sejam Chromebooks não podem ser supervisionados. O {app} aplica as mesmas regras no Android, iOS, Windows e macOS.",
                price: "Grátis",
                notes: {
                    bonuses: "A criança pode pedir mais tempo, mas um responsável precisa aprovar cada pedido.",
                    locationSchedules: "Só alertas de localização, sem regras baseadas em onde a criança está.",
                    ios: "iPhones e iPads não podem ser supervisionados. Apenas algumas configurações da Conta Google se aplicam.",
                    windows: "Somente Chromebooks podem ser supervisionados, outros computadores não.",
                    macos: "Somente Chromebooks podem ser supervisionados, outros computadores não."
                },
                reasons: {
                    devices: {title: "Todos os dispositivos, não só Android", text: "As crianças raramente ficam em uma só plataforma. O {app} aplica as mesmas regras ao iPad da vovó, ao notebook Windows da escola e ao Mac da família."},
                    budget: {title: "Um só limite para todos os dispositivos", text: "O {app} conta o tempo de tela por criança, não por dispositivo. Trocar do celular para o tablet não zera o relógio."},
                    accounts: {title: "Sem Conta Google para a criança", text: "As crianças são perfis na sua família, e os dispositivos entram com um código de pareamento. Você entra com Google, Microsoft, Apple ou um link por e-mail."}
                }
            },
            familySafety: {
                summary: "Forte no Windows e no Xbox, mas os limites de tempo de tela não chegam a iPhones, iPads nem Macs.",
                intro: "O Microsoft Family Safety é grátis e funciona bem em PCs Windows e consoles Xbox. Os limites de tempo de tela não se aplicam a iPhones, iPads nem Macs, no Android só há limites por app, e o filtro de sites só funciona no Microsoft Edge. O {app} aplica as mesmas regras no Android, iOS, Windows e macOS.",
                price: "Grátis",
                notes: {
                    bonuses: "A criança pode pedir mais tempo, mas um responsável precisa aprovar cada pedido.",
                    android: "Apenas limites para apps e jogos, sem limite de tempo de tela para o dispositivo inteiro.",
                    ios: "O app para iOS é para os responsáveis. Os limites de tempo de tela não se aplicam a iPhones e iPads."
                },
                reasons: {
                    devices: {title: "Regras que acompanham a criança no iPhone e no Mac", text: "Limites diários, horários permitidos, agendas e modo férias funcionam igual em todas as plataformas que o {app} suporta, incluindo iOS e macOS."},
                    browsers: {
                        title: "Filtro de sites em qualquer navegador",
                        text: "O Family Safety filtra sites no Microsoft Edge e bloqueia os outros navegadores para isso funcionar. O {app} filtra via NextDNS no nível do DNS, seja qual for o navegador da criança."
                    },
                    offline: {title: "Pause a proteção, mesmo offline", text: "Veja o código do responsável no painel e digite no dispositivo. Funciona sem internet, só pode ser usado uma vez, e a proteção sempre volta sozinha."}
                }
            },
            qustodio: {
                summary: "Suporta todas as plataformas, mas tem código fechado e custa a partir de US$ 59,95 por ano.",
                intro: "O Qustodio suporta muitos dispositivos e tem uma longa lista de recursos, com um preço à altura: o plano Basic custa US$ 59,95 e o Complete custa US$ 104,95 por ano. O {app} também cobre Android, iOS, Windows e macOS, começa grátis e é totalmente de código aberto.",
                price: "A partir de US$ 59,95 por ano",
                notes: {locationSchedules: "Só alertas de localização, sem regras baseadas em onde a criança está."},
                reasons: {
                    price: {title: "Pague menos, ou nada", text: "O {app} é grátis para uma criança e um dispositivo. O Plus custa {plus} por ano, e o Max, com até 10 crianças e o servidor MCP, custa {max} por ano."},
                    openSource: {title: "Código aberto, nada escondido", text: "O serviço web e todos os apps das crianças são de código aberto. Confira exatamente o que é coletado, ou rode o seu próprio servidor {app}."},
                    privacy: {
                        title: "Regras claras em vez de vigilância",
                        text: "O {app} é sobre regras que a criança entende: limites de tempo, horários permitidos, políticas de apps e agendas. O modo privacidade desliga a coleta automática de localização por criança."
                    }
                }
            },
            bark: {
                summary: "Baseado em vasculhar as mensagens e redes sociais da criança, a partir de US$ 14 por mês.",
                intro: "O Bark é conhecido por monitorar mensagens, apps e redes sociais, e alertar os pais sobre possíveis perigos. Isso significa um serviço lendo as conversas privadas da criança, e os planos começam em US$ 14 por mês. O {app} segue outro caminho: limites e regras claras em todos os dispositivos, sem ler mensagens.",
                price: "A partir de US$ 14 por mês",
                notes: {locationSchedules: "Só alertas de localização, sem regras baseadas em onde a criança está."},
                reasons: {
                    privacy: {title: "Regras, sem ler mensagens", text: "O {app} nunca lê as mensagens, conversas ou fotos da criança. Ele gerencia tempo, apps e sites, o que preserva a confiança entre vocês."},
                    price: {title: "Preço anual, não uma conta mensal", text: "O {app} é grátis para uma criança e um dispositivo, e o plano Max custa {max} por ano para até 10 crianças."},
                    budget: {title: "Tempo de tela que soma tudo", text: "Um limite diário por criança, compartilhado entre todos os dispositivos dela, com horários permitidos, modo férias e agendas para a hora da lição."}
                }
            },
            nortonFamily: {
                summary: "Vem com as assinaturas de segurança da Norton, sem suporte a computadores Mac.",
                intro: "O Norton Family supervisiona PCs Windows, dispositivos Android, iPhones e iPads, e está incluído em alguns planos de segurança Norton 360. Macs não são suportados, e muitas vezes é preciso comprar um pacote antivírus inteiro para tê-lo. O {app} é um serviço dedicado de controle parental para Android, iOS, Windows e macOS.",
                price: "Assinatura paga, incluída em alguns planos Norton 360",
                notes: {locationSchedules: "Só alertas de localização, sem regras baseadas em onde a criança está.", macos: "Computadores Mac não são suportados."},
                reasons: {
                    devices: {title: "Macs incluídos", text: "O {app} tem um app nativo para macOS com as mesmas regras dos celulares, tablets e PCs Windows."},
                    focus: {title: "Controle parental, não um pacote antivírus", text: "Tenha exatamente o que as famílias precisam: limites de tempo, políticas de apps, agendas, localização e uma linha do tempo de atividades, começando grátis."},
                    offline: {title: "Pause a proteção, mesmo offline", text: "Veja o código do responsável no painel e digite no dispositivo. Funciona sem internet, só pode ser usado uma vez, e a proteção sempre volta sozinha."}
                }
            }
        }
    },
    pricing: {
        seoTitle: "Preços",
        seoDescription: "Os planos Free, Plus e Max do Saidatela.",
        eyebrow: "Preços",
        titleLead: "Planos anuais simples,",
        titleEmphasis: "sem surpresas.",
        intro: "Comece grátis com uma criança e um dispositivo. Faça upgrade quando a família crescer. Os planos pagos são cobrados anualmente pela Stripe e podem ser cancelados a qualquer momento.",
        promo: "O {plan} é grátis para todas as famílias até {date}",
        promoTail: "Sem pagamento, é só se cadastrar.",
        mostFamilies: "O preferido das famílias",
        includesMcp: "Inclui MCP",
        perYear: "por ano",
        freeForever: "Grátis para sempre",
        perMonth: "Cerca de {price} por mês",
        startFree: "Comece grátis",
        choose: "Escolher {plan}",
        yourPlan: "Seu plano",
        upgradeTo: "Fazer upgrade para o {plan}",
        switchTo: "Mudar para o {plan}",
        downgradeTo: "Mudar para o plano {plan}",
        vatNote: "Os preços incluem impostos quando aplicável. Você pode gerenciar ou cancelar sua assinatura a qualquer momento."
    },
    plans: {
        autoLocation: "Localização automática",
        locationSchedules: "Horários por localização",
        aiAdvice: "Conselhos semanais de IA para cada criança",
        parents: {one: "{count} conta de responsável", other: "{count} contas de responsáveis vinculadas"},
        children: {one: "{count} criança", other: "{count} crianças"},
        devices: {one: "{count} dispositivo por criança", other: "{count} dispositivos por criança"},
        customSchedules: "Agendas personalizadas",
        noCustomSchedules: "Sem agendas personalizadas",
        mcp: "Servidor MCP para assistentes de IA",
        noMcp: "Sem servidor MCP",
        crossPlatform: "Android, iOS, macOS, Windows",
        core: "Tempo de tela, regras de apps, modo férias",
        location: "Pedidos de localização e linha do tempo de atividades"
    },
    legal: {
        navigation: "Informações legais",
        terms: "Termos e Condições",
        privacy: "Política de Privacidade",
        impressum: "Impressum",
        updated: "Em vigor desde {date}",
        failed: "Não foi possível carregar esta página."
    },
    downloads: {
        seoTitle: "Downloads",
        seoDescription: "Baixe o app Saidatela para crianças no iOS, Android, Windows e macOS.",
        eyebrow: "Downloads",
        titleLead: "Instale o app da criança",
        titleEmphasis: "em cada dispositivo.",
        intro: "Instale o {app} em cada dispositivo que a criança usa e depois conecte-o pelo painel com um código de pareamento.",
        comingSoon: "Em breve",
        ios: {
            text: "iPhone e iPad com iOS 16 ou mais recente. Distribuído como beta pelo Apple TestFlight.",
            action: "Entrar no TestFlight",
            note: "Instale primeiro o app TestFlight pela App Store e depois abra o link de convite no dispositivo."
        },
        android: {
            text: "Celulares e tablets com Android 8 ou mais recente.",
            action: "Baixar o APK",
            note: "Permita a instalação de apps pelo navegador quando o Android pedir e depois abra o arquivo baixado.",
            playAction: "Baixar no Google Play",
            playNote: "Instale diretamente pelo Google Play no dispositivo da criança."
        },
        windows: {
            text: "PCs e notebooks com Windows 10 versão 2004 ou mais recente, ou Windows 11, 64 bits.",
            action: "Baixar o instalador",
            note: "Execute o instalador com uma conta de administrador. O Windows SmartScreen pode pedir uma confirmação."
        },
        macos: {
            text: "Computadores Mac com macOS 14 Sonoma ou mais recente. Funciona pela barra de menus.",
            action: "Baixar para Mac",
            note: "Instale com uma conta de administrador e depois aprove as permissões que o macOS pedir."
        },
        nextStep: "Instalou o app? Crie um código de pareamento no painel para conectar o dispositivo à criança.",
        openDashboard: "Abrir o painel"
    },
    support: {
        seoTitle: "Ajuda",
        seoDescription: "Tire suas dúvidas sobre o Saidatela.",
        title: "Ajuda",
        chatTitle: "Chat de suporte do {app}",
        contactTitle: "Fale com a gente",
        contactLead: "O assistente de chat ainda não está configurado. Envie um e-mail para",
        contactTail: "e responderemos o quanto antes."
    },
    login: {
        seoTitle: "Entrar",
        eyebrow: "Responsáveis",
        titleLead: "Bem-vindo",
        titleEmphasis: "de volta.",
        titleTail: "Ou simplesmente bem-vindo.",
        intro: "Entre ou crie sua conta em um só passo. Sem senhas para decorar: o primeiro acesso cria sua família, e os outros responsáveis entram por convite.",
        providers: "Contas Google, Microsoft pessoal e Apple, ou um link de acesso único por e-mail",
        sameEmail: "Contas com o mesmo e-mail entram na mesma conta de responsável",
        free: "Grátis para uma criança e um dispositivo, faça upgrade quando quiser",
        inviteNotice: "Você está aceitando um convite. Entre com o e-mail para o qual o convite foi enviado.",
        recoveryNotice: "Você saiu do bloqueio do app, então este dispositivo só entra com um link por e-mail. Informe seu e-mail para receber um link de acesso.",
        continueWith: "Continuar com {provider}",
        orEmail: "ou use seu e-mail",
        email: "E-mail",
        emailPlaceholder: "voce@exemplo.com",
        sendLink: "Enviar link de acesso",
        linkSent: "Confira sua caixa de entrada: enviamos um link de acesso.",
        noMethods: "Nenhum método de login foi configurado ainda. Defina os client IDs do Google, Microsoft ou Apple, ou a senha SMTP."
    },
    invite: {
        seoTitle: "Convite",
        title: "Convite para a família",
        missingToken: "Este link de convite está sem o token.",
        joined: "Você entrou na família.",
        acceptText: "Aceite o convite para gerenciar a família que convidou você, junto com os outros responsáveis. Para entrar, a sua própria família precisa estar vazia (sem crianças nem outros responsáveis).",
        accept: "Aceitar convite",
        signInText: "Entre com o e-mail para o qual o convite foi enviado e ele será aceito automaticamente.",
        signIn: "Entrar para aceitar"
    },
    authorize: {
        seoTitle: "Conectar um app",
        wantsAccess: "quer acessar a sua família Saidatela",
        signedInAs: "Conectado como {email}.",
        useAnotherAccount: "Usar outra conta",
        canDoTitle: "Ele poderá:",
        canScreenTime: "consultar tempo de tela e uso de apps",
        canRules: "alterar as regras de tempo de tela",
        canManage: "gerenciar crianças, dispositivos e responsáveis",
        canBilling: "enviar links de cobrança",
        from: "Identifica-se como {host}.",
        selfNamed: "Este nome é informado pelo próprio app.",
        redirect: "Ele vai te enviar de volta para {host}.",
        localWarning: "Este app roda neste dispositivo. Continue apenas se você acabou de começar a conectá-lo.",
        planRequired: "Conexões MCP estão disponíveis no plano Max.",
        upgrade: "Fazer upgrade para o Max",
        approve: "Permitir",
        deny: "Negar",
        done: "Você pode voltar para {app}.",
        denied: "Acesso negado. Você pode voltar para {app}.",
        invalid: "Esta solicitação de autorização é inválida ou expirou.",
        loading: "Verificando a solicitação de autorização...",
        backToDashboard: "Voltar ao painel"
    },
    error: {
        eyebrow: "Erro",
        notFoundTitle: "Página não encontrada",
        notFoundText: "A página que você procura não existe ou mudou de endereço.",
        text: "Ocorreu um erro inesperado. Tente novamente.",
        backHome: "Voltar ao início",
        contactSupport: "Falar com o suporte"
    }
}

export default site
