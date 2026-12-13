import {expect, spyOn, test} from "bun:test"
import nodemailer from "nodemailer"
import {sendMail} from "../server/domain/mail/send"
import {resetSettings} from "../server/utils/settings"

test("mail sender routing uses the no-reply address only when requested and configured", async () => {
    const options = {
        SDT_mail_host: "smtp.example.test",
        SDT_mail_user: "",
        SDT_mail_from: "Saidatela <info@example.test>",
        SDT_mail_noreplyFrom: "Saidatela <noreply@example.test>"
    }
    const previous = Object.fromEntries(Object.keys(options).map((key) => [key, process.env[key]]))
    const transport = nodemailer.createTransport({streamTransport: true})
    const createTransport = spyOn(nodemailer, "createTransport").mockReturnValue(transport)
    const delivered = spyOn(transport, "sendMail")
    try {
        Object.assign(process.env, options)
        resetSettings()
        const message = {to: "guardian@example.test", subject: "Test", text: "Test", html: "<p>Test</p>"}
        expect(await sendMail({...message, sender: "noreply"})).toBe(true)
        expect(await sendMail({...message, sender: "default"})).toBe(true)
        process.env.SDT_mail_noreplyFrom = ""
        resetSettings()
        expect(await sendMail({...message, sender: "noreply"})).toBe(true)
        expect(delivered.mock.calls.map(([mail]) => mail.from)).toEqual([options.SDT_mail_noreplyFrom, options.SDT_mail_from, options.SDT_mail_from])
    } finally {
        delivered.mockRestore()
        createTransport.mockRestore()
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key]
            else process.env[key] = value
        }
        resetSettings()
    }
})
