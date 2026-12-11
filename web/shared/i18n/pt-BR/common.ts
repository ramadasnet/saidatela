// Brazilian Portuguese texts shared by the whole website and dashboard.
import type {Messages} from "../en"

const common: Messages["common"] = {
    language: "Idioma",
    loading: "Carregando…",
    soon: "em breve",
    tagline: "Proteja os dispositivos dos seus filhos",
    weekdays: {mon: "Segunda-feira", tue: "Terça-feira", wed: "Quarta-feira", thu: "Quinta-feira", fri: "Sexta-feira", sat: "Sábado", sun: "Domingo"},
    weekdaysShort: {mon: "Seg", tue: "Ter", wed: "Qua", thu: "Qui", fri: "Sex", sat: "Sáb", sun: "Dom"},
    time: {
        never: "nunca",
        justNow: "agora mesmo",
        minutesAgo: "há {count} min",
        hoursAgo: "há {count} h",
        yesterday: "ontem",
        daysAgo: {one: "há {count} dia", other: "há {count} dias"},
        unlimited: "Ilimitado",
        minutes: {one: "{count} minuto", other: "{count} minutos"},
        minutesShort: "{count} min",
        perYear: "{price}/ano"
    },
    errors: {
        generic: "Algo deu errado"
    }
}

export default common
