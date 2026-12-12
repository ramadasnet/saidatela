// Brazilian Portuguese texts produced by the server: API errors, emails and dashboard notifications.
import type {Messages} from "../en"

const server: Messages["server"] = {
    errors: {
        tooManyRequests: "Muitas solicitações, tente novamente mais tarde",
        invalidId: "Identificador inválido",
        invalidRequest: "Alguns dos valores enviados são inválidos",
        authRequired: "É necessário fazer login",
        ownerOnly: "Somente o responsável principal da família pode fazer isso",
        familyMissing: "O registro da família não foi encontrado",
        supportConsentChanged: "As informações de acesso do suporte mudaram. Recarregue a página e tente novamente.",
        unknownProvider: "Provedor de login desconhecido",
        missingLoginToken: "Token de login ausente",
        loginFailed: "Falha no login",
        loginCancelled: "O login foi cancelado ou negado",
        emailLoginNotConfigured: "O login por e-mail não está configurado",
        loginLinkInvalid: "Este link de login é inválido ou expirou",
        loginNoAccount: "Não existe uma conta para este e-mail. Crie uma primeiro com Google, Microsoft ou Apple.",
        providerFailed: "Falha no login com {provider} ({status})",
        loginSessionExpired: "A sessão de login é inválida ou expirou, tente novamente",
        profileUnreadable: "Não foi possível ler o perfil de {provider}",
        microsoftPersonalOnly: "Apenas contas pessoais da Microsoft são aceitas. Para contas corporativas ou escolares, use outra opção de login.",
        providerNotConfigured: "O login com {provider} não está configurado",
        mcpPlan: "O MCP está disponível no plano Max. Faça upgrade para usá-lo.",
        oauthUnknownClient: "Este app não está registrado no Saidatela.",
        oauthRedirectMismatch: "O endereço de retorno do app não corresponde ao seu registro.",
        oauthRequestInvalid: "Esta solicitação de autorização é inválida ou expirou.",
        noVerifiedEmail: "Sua conta não tem um endereço de e-mail verificado",
        parentLimit: {one: "Seu plano {plan} permite {count} conta de responsável", other: "Seu plano {plan} permite {count} contas de responsáveis"},
        alreadyMember: "Este responsável já faz parte da sua família",
        inviteInvalid: "Este convite é inválido ou expirou",
        inviteWrongEmail: "Este convite foi enviado para {email}",
        inviteFamilyGone: "A família que enviou o convite não existe mais",
        inviteFamilyFull: "A família que enviou o convite atingiu o limite de contas de responsáveis",
        leaveFamilyFirst: "Remova seus filhos e os outros responsáveis da sua família atual antes de entrar em outra",
        cancelSubscriptionFirst: "Cancele a assinatura da sua família antes de entrar em outra",
        ownerCannotBeRemoved: "O responsável principal da família não pode ser removido",
        parentNotFound: "Responsável não encontrado nesta família",
        inviteNotFound: "Convite não encontrado",
        childLimit: {one: "Seu plano {plan} permite {count} filho. Faça upgrade para adicionar mais.", other: "Seu plano {plan} permite {count} filhos. Faça upgrade para adicionar mais."},
        deviceLimit: {one: "Seu plano {plan} permite {count} dispositivo por filho. Faça upgrade para adicionar mais.", other: "Seu plano {plan} permite {count} dispositivos por filho. Faça upgrade para adicionar mais."},
        schedulesRequirePlan: "Horários personalizados exigem o plano Plus ou Max",
        locationSchedulesRequirePlan: "Horários por localização exigem o plano Max",
        extraTimePreset: "O tempo extra deve ser de {presets} minutos",
        bonusesDisabled: "Esta criança não tem bônus de tempo",
        bonusesUsedUpWeek: "Todos os bônus de tempo desta semana já foram usados",
        bonusesUsedUpMonth: "Todos os bônus de tempo deste mês já foram usados",
        bonusDailyLimit: "O máximo diário de bônus de tempo foi atingido. Mais bônus amanhã",
        timeRequestBonusesUsedUpWeek: "Todos os bônus de tempo desta semana já foram usados, então não é possível pedir mais tempo até a próxima semana",
        timeRequestBonusesUsedUpMonth: "Todos os bônus de tempo deste mês já foram usados, então não é possível pedir mais tempo até o próximo mês",
        timeRequestsDisabled: "Pedir mais tempo está desativado enquanto os bônus de tempo estiverem ativos",
        childNotFound: "Filho não encontrado",
        deviceNotFound: "Dispositivo não encontrado",
        requestNotFound: "Pedido não encontrado",
        requestAlreadyApproved: "Este pedido já foi aprovado",
        requestAlreadyDenied: "Este pedido já foi recusado",
        requestExpired: "Este pedido expirou",
        billingNotConfigured: "A cobrança ainda não está configurada",
        checkoutFailed: "A Stripe não retornou um link de pagamento",
        paymentDeclined: "O pagamento foi recusado. Atualize sua forma de pagamento na área de cobrança e tente novamente.",
        chargeChanged: "O valor desta mudança foi alterado, por isso nada mudou. Escolha o plano novamente para ver o novo valor.",
        planAlreadyActive: "Sua família já assina este plano",
        planChangeBlocked: "Reative sua assinatura ou quite o pagamento pendente antes de mudar de plano",
        noBillingAccount: "Esta família ainda não tem uma conta de cobrança",
        noRenewingSubscription: "Esta família não tem uma assinatura com renovação para rebaixar",
        noScheduledDowngrade: "Esta assinatura não tem um rebaixamento agendado para desfazer",
        reactivationPreset: "A reativação automática deve ser de {presets} minutos",
        deviceAlreadyPaired: "Este dispositivo já está pareado",
        deviceNotPaired: "Este dispositivo ainda não foi pareado",
        deviceNotCovered: "Este dispositivo não está incluído no seu plano. Faça upgrade para usá-lo novamente.",
        pairingCodeInvalid: "Código de pareamento inválido ou expirado",
        pairingCodeUsed: "Este código de pareamento já foi usado",
        wrongPlatform: "Este dispositivo foi registrado como {platform}",
        childGone: "O filho deste dispositivo não existe mais",
        commandNotFound: "Comando não encontrado",
        deviceTokenRequired: "Token do dispositivo obrigatório",
        deviceNotLinked: "O dispositivo não está vinculado",
        aiNotConfigured: "As recomendações de IA ainda não estão configuradas",
        aiAdviceRequiresPlan: "Os conselhos de IA exigem o plano Max",
        aiRequestFailed: "Não foi possível obter recomendações de IA agora, tente novamente mais tarde",
        aiInvalidResponse: "O provedor de IA retornou uma resposta inesperada, tente novamente",
        aiRecommendationNotFound: "Nenhuma recomendação de IA encontrada para este filho",
        aiActionNotFound: "Ação recomendada não encontrada"
    },
    mail: {
        footer: "Este e-mail foi enviado pelo Saidatela.",
        linkFallback: "Se o botão não funcionar, abra este link: {url}",
        magicLink: {
            subject: "Entrar no {app}",
            text: "Use este link para entrar no {app}: {link}\n\nO link expira em {minutes} minutos. Se você não solicitou, pode ignorar este e-mail.",
            title: "Entrar",
            body: "Use o botão abaixo para entrar. O link expira em {minutes} minutos. Se você não solicitou, pode ignorar este e-mail.",
            action: "Entrar no {app}"
        },
        invite: {
            subject: "{inviter} convidou você para {family} no {app}",
            text: "{inviter} convidou você para gerenciar {family} no {app}. Aceite o convite aqui: {link}",
            title: "Você foi convidado",
            body: "{inviter} convidou você para ajudar a gerenciar {family} no {app}. Entre com o endereço de e-mail para o qual este convite foi enviado.",
            action: "Aceitar convite"
        },
        timeRequest: {
            subject: "{child} pede mais {minutes} minutos no {app}",
            title: "{child} pede mais {minutes} minutos",
            body: "O tempo de tela de {child} acabou e ele(a) pede mais {minutes} minutos. Use um dos botões abaixo: o pedido só pode ser decidido uma vez.",
            bodyOnDevice: "O tempo de tela de {child} acabou no {device} e ele(a) pede mais {minutes} minutos. Use um dos botões abaixo: o pedido só pode ser decidido uma vez.",
            expires: "Os links expiram em {expiry} minutos.",
            approve: "Aprovar {minutes} min",
            deny: "Recusar pedido",
            dashboardAction: "Gerenciar esta criança no painel",
            approveLink: "Aprovar ({minutes} min): {url}",
            denyLink: "Recusar: {url}"
        }
    },
    notifications: {
        devicePaired: {title: "Dispositivo pareado", message: "{device} agora está protegido pelo Saidatela.", messageWithChild: "{device} foi vinculado a {child} e agora está protegido pelo Saidatela."},
        memberJoined: {title: "Responsável adicionado", message: "{name} entrou na sua família"},
        planChanged: {title: "Plano atualizado", message: "Sua família agora está no plano {plan}."},
        aiAdviceDisabled: {
            title: "Conselhos de IA desativados",
            message: "Nenhum conselho foi aplicado nas últimas {weeks} semanas, por isso as recomendações para os filhos foram desativadas. Você pode ativá-las novamente nas configurações da conta."
        },
        promoEnded: {
            title: "O {promo} gratuito terminou",
            message: "Sua família agora está no plano {plan}: só {children} e {devices} por filho continuam protegidos. Assine para proteger todos novamente.",
            children: {one: "o primeiro filho", other: "os primeiros {count} filhos"},
            devices: {one: "o primeiro dispositivo", other: "os primeiros {count} dispositivos"}
        },
        codeUnlock: {
            title: "Proteção pausada com um código do responsável",
            message: "{device} foi desbloqueado com um código do responsável. A proteção volta automaticamente em {reactivateAt}.",
            messageManual: "{device} foi desbloqueado com um código do responsável."
        },
        tampered: {
            title: "Proteção violada",
            device_admin_removed: "No {device}, o administrador do dispositivo foi desativado. Verifique o dispositivo.",
            accessibility_disabled: "No {device}, o serviço de acessibilidade foi desligado. Verifique o dispositivo.",
            authorization_revoked: "No {device}, a autorização do Tempo de Uso foi revogada. Verifique o dispositivo.",
            service_stopped: "No {device}, o serviço do Saidatela foi interrompido. Verifique o dispositivo."
        },
        bonusUsed: {
            title: "Bônus de tempo usado",
            messageWeek: "{child} usou um bônus de tempo em {device}: mais {minutes} minutos ({used} de {count} nesta semana)",
            messageMonth: "{child} usou um bônus de tempo em {device}: mais {minutes} minutos ({used} de {count} neste mês)"
        },
        timeRequested: {title: "Tempo extra solicitado", message: "{child} pede mais {minutes} minutos"},
        timeApproved: {title: "Tempo extra aprovado", message: "{child} recebeu mais {minutes} minutos ({by})", messageViaLink: "{child} recebeu mais {minutes} minutos (link do e-mail)"},
        timeDenied: {title: "Tempo extra recusado", message: "O pedido de {minutes} minutos de {child} foi recusado ({by})", messageViaLink: "O pedido de {minutes} minutos de {child} foi recusado (link do e-mail)"}
    }
}

export default server
