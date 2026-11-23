// Brazilian Portuguese texts of the public website: landing pages, login, invitation and error page.
import type {Messages} from "../en"

const site: Messages["site"] = {
    nav: {
        features: "Recursos",
        pricing: "Preços",
        support: "Suporte",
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
            mcp: {name: "Servidor MCP", description: "Controle os dispositivos dos seus filhos diretamente pelo ChatGPT, Claude, Grok Bot e outros assistentes de IA."}
        }
    },
    pricing: {
        seoTitle: "Preços",
        seoDescription: "Os planos Free, Plus e Max do Saidatela.",
        eyebrow: "Preços",
        titleLead: "Planos anuais simples,",
        titleEmphasis: "sem surpresas.",
        intro: "Comece grátis com uma criança e um dispositivo. Faça upgrade quando a família crescer. Os planos pagos são cobrados anualmente pela Creem e podem ser cancelados a qualquer momento.",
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
        autoLocation: "Localização automática (Plus e Max)",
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
            note: "Permita a instalação de apps pelo navegador quando o Android pedir e depois abra o arquivo baixado."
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
        seoTitle: "Suporte",
        seoDescription: "Tire suas dúvidas sobre o Saidatela.",
        eyebrow: "Suporte",
        title: "Como podemos ajudar?",
        intro: "Pergunte ao nosso assistente qualquer coisa sobre configurar dispositivos, planos ou as regras que você pode definir. Se ele não souber ajudar, vai indicar como falar com a gente.",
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
