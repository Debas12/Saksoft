import { LightningElement, api, wire, track } from 'lwc';
import { getRecord } from 'lightning/uiRecordApi';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getRecipientEmails from '@salesforce/apex/RecipientAutoPopulationPOC.getRecipientEmails';
import getTemplates from '@salesforce/apex/EmailTemplatePOC.getTemplates';
import getTemplateContent from '@salesforce/apex/EmailTemplatePOC.getTemplateContent';
import sendEmailWithAttachments from '@salesforce/apex/EmailSenderPOC.sendEmailWithAttachments';

export default class EmailComposerPOC extends LightningElement {
    @api recordId;
    
    @track toEmail = '';
    @track ccEmail = '';
    @track subject = '';
    @track body = '';
    @track selectedTemplate = '';
    @track selectedRecipientType = 'Customer';
    @track attachments = [];
    @track templates = [];
    @track warningMessage = '';
    @track showPreview = false;
    @track isLoading = false;

    recipientTypeOptions = [
        { label: 'Customer', value: 'Customer' },
        { label: 'Member', value: 'Member' },
        { label: 'Both', value: 'Both' },
        { label: 'Other', value: 'Other' }
    ];

    @wire(getRecord, { recordId: '$recordId', fields: ['Case.Id'] })
    caseRecord;

    connectedCallback() {
        this.loadTemplates();
    }

    async loadTemplates() {
        try {
            this.templates = await getTemplates();
            this.templates = this.templates.map(t => ({ label: t.Name, value: t.Id }));
        } catch (error) {
            this.showError('Error loading templates');
        }
    }

    async handleRecipientTypeChange(event) {
        this.selectedRecipientType = event.detail.value;
        this.isLoading = true;
        this.warningMessage = '';

        try {
            const result = await getRecipientEmails({
                caseId: this.recordId,
                recipientType: this.selectedRecipientType
            });

            this.toEmail = result.toEmail || '';
            this.ccEmail = result.ccEmail || '';
            this.warningMessage = result.warning || result.infoMessage || '';

        } catch (error) {
            this.showError('Error loading recipient emails');
        } finally {
            this.isLoading = false;
        }
    }

    async handleTemplateSelect(event) {
        const templateId = event.detail.value;
        this.selectedTemplate = templateId;

        if (templateId) {
            try {
                const content = await getTemplateContent({
                    templateId: templateId,
                    caseId: this.recordId
                });

                // Parse subject and body from template
                this.body = content;
                // You can parse subject from template if needed
            } catch (error) {
                this.showError('Error loading template');
            }
        }
    }

    handleSubjectChange(event) {
        this.subject = event.detail.value;
    }

    handleBodyChange(event) {
        this.body = event.detail.value;
    }

    handleFileUpload(event) {
        const files = event.detail.files;
        files.forEach(file => {
            this.attachments.push({
                id: Math.random().toString(36),
                name: file.name,
                contentVersionId: file.id,
                passwordProtected: false,
                password: ''
            });
        });
    }

    handlePasswordToggle(event) {
        const attachmentId = event.detail;
        const att = this.attachments.find(a => a.id === attachmentId);
        if (att) att.passwordProtected = !att.passwordProtected;
    }

    handlePasswordChange(event) {
        const { attachmentId, password } = event.detail;
        const att = this.attachments.find(a => a.id === attachmentId);
        if (att) att.password = password;
    }

    handleRemoveAttachment(event) {
        const attachmentId = event.detail;
        this.attachments = this.attachments.filter(a => a.id !== attachmentId);
    }

    handlePreviewClick() {
        if (this.validateForm()) {
            this.showPreview = true;
        }
    }

    async handleSendClick() {
        if (this.validateForm()) {
            this.isLoading = true;

            try {
                const attachmentsData = this.attachments.map(a => ({
                    contentVersionId: a.contentVersionId,
                    passwordProtected: a.passwordProtected,
                    password: a.password
                }));

                const result = await sendEmailWithAttachments({
                    caseId: this.recordId,
                    toEmail: this.toEmail,
                    ccEmail: this.ccEmail,
                    subject: this.subject,
                    body: this.body,
                    attachments: attachmentsData
                });

                if (result.success) {
                    this.showSuccess('Email sent successfully');
                    this.clearForm();
                    this.showPreview = false;
                } else {
                    this.showError(result.message);
                }

            } catch (error) {
                this.showError('Error sending email');
            } finally {
                this.isLoading = false;
            }
        }
    }

    validateForm() {
        if (!this.toEmail) {
            this.showError('Recipient email is required');
            return false;
        }
        if (!this.subject) {
            this.showError('Subject is required');
            return false;
        }
        if (!this.body) {
            this.showError('Message body is required');
            return false;
        }
        return true;
    }

    clearForm() {
        this.subject = '';
        this.body = '';
        this.attachments = [];
        this.selectedTemplate = '';
    }

    handleClosePreview() {
        this.showPreview = false;
    }

    showSuccess(message) {
        this.dispatchEvent(new ShowToastEvent({ title: 'Success', message, variant: 'success' }));
    }

    showError(message) {
        this.dispatchEvent(new ShowToastEvent({ title: 'Error', message, variant: 'error', mode: 'sticky' }));
    }
}