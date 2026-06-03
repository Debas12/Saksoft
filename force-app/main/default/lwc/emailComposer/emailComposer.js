import { LightningElement, api, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getCaseData from '@salesforce/apex/EmailComposerController.getCaseData';
import getTemplates from '@salesforce/apex/EmailTemplatePOC.getTemplates';
import getMemberData from '@salesforce/apex/EmailComposerController.getMemberDataById';
import sendEmail from '@salesforce/apex/EmailComposerController.sendEmail';
import getTemplateContent from '@salesforce/apex/EmailComposerController.getTemplateContent';

export default class EmailComposer extends LightningElement {
    @api recordId;

    @track isLoading = false;
    @track validationError = '';

    @track caseNumber = '';
    @track caseSubject = '';
    @track caseId = '';
    @track memberLookupId = '';
    @track customerEmail = '';
    @track customerName = '';
    @track customerMobile = '';

    @track recipientType = 'Customer';
    @track recipientTypeOptions = [
        { label: 'Customer', value: 'Customer' },
        { label: 'Member', value: 'Member' },
        { label: 'Both', value: 'Both' },
        { label: 'Other', value: 'Other' }
    ];
    @track toAddresses = '';
    @track ccAddresses = '';
    @track isToDisabled = true;
    @track isCcDisabled = true;
    @track showCcField = false;

    @track showMemberSnapshot = false;
    @track memberWarning = '';
    @track memberSnapshot = {
        name: '',
        externalId: '',
        status: '',
        primaryEmail: '',
        additionalEmails: []
    };

    @track selectedTemplateId = '';
    @track templateOptions = [];
    @track templatePreview = '';
    @track emailBody = '';
    @track emailSubject = 'Support Ticket Update';

    @track dynamicFieldOptions = [
        { label: 'Customer Name', value: '{{Customer_Name}}' },
        { label: 'Ticket ID', value: '{{Ticket_ID}}' },
        { label: 'Customer Mobile Number', value: '{{Customer_Mobile}}' },
        { label: 'Case Subject', value: '{{Case_Subject}}' },
        { label: 'Member Name', value: '{{Member_Name}}' }
    ];

    @track attachments = [];
    @track acceptedFormats = ['.pdf', '.doc', '.docx', '.jpg', '.png', '.txt'];

    @track showPreviewModal = false;
    @track previewTo = '';
    @track previewCc = '';
    @track previewSubject = '';
    @track previewBody = '';
    @track previewAttachments = [];

    connectedCallback() {
        this.loadCaseData();
        this.loadTemplates();
    }

    async loadCaseData() {
        this.isLoading = true;
        try {
            const result = await getCaseData({ caseId: this.recordId });
            this.caseNumber = result.caseNumber;
            this.caseSubject = result.subject;
            this.caseId = result.id;
            this.memberLookupId = result.memberId;
            this.customerEmail = result.customerEmail;
            this.customerName = result.customerName;
            this.customerMobile = result.customerMobile;

            if (this.recipientType === 'Customer') {
                this.toAddresses = this.customerEmail;
                this.ccAddresses = '';
                this.showCcField = false;
            }

            if (this.memberLookupId) {
                await this.loadMemberData();
            }
        } catch (error) {
            this.validationError = 'Error loading case data: ' + (error.body?.message || error.message);
        } finally {
            this.isLoading = false;
        }
    }

    async loadMemberData() {
        try {
            const member = await getMemberData({ memberId: this.memberLookupId });
            if (member) {
                this.showMemberSnapshot = true;
                this.memberSnapshot = {
                    name: member.name,
                    externalId: member.externalId || 'N/A',
                    status: member.status || 'Active',
                    primaryEmail: member.primaryEmail,
                    additionalEmails: member.additionalEmails || []
                };

                this.autoPopulateRecipients();
            }
        } catch (error) {
            console.error('Error loading member:', error);
        }
    }

    async loadTemplates() {
        try {
            const templates = await getTemplates();
            this.templateOptions = templates.map(template => ({
                label: template.Name,
                value: template.Id
            }));
        } catch (error) {
            console.error('Error loading templates:', error);
        }
    }

    async handleRecipientTypeChange(event) {
        this.recipientType = event.detail.value;
        this.validationError = '';
        this.memberWarning = '';

        if ((this.recipientType === 'Member' || this.recipientType === 'Both') &&
            this.memberLookupId && !this.memberSnapshot.name) {
            await this.loadMemberData();
        }

        this.autoPopulateRecipients();
    }

    autoPopulateRecipients() {
        switch (this.recipientType) {
            case 'Customer':
                this.toAddresses = this.customerEmail;
                this.ccAddresses = '';
                this.isToDisabled = true;
                this.isCcDisabled = true;
                this.showCcField = false;
                this.showMemberSnapshot = false;

                if (!this.customerEmail) {
                    this.validationError = 'No customer email found in Preferred Communication section.';
                }
                break;

            case 'Member':
                if (this.memberSnapshot.primaryEmail) {
                    this.toAddresses = this.memberSnapshot.primaryEmail;
                    this.ccAddresses = '';
                    this.isToDisabled = true;
                    this.isCcDisabled = true;
                    this.showCcField = false;
                    this.showMemberSnapshot = true;
                } else {
                    this.memberWarning = 'No email found for selected Member. Please verify Member Master.';
                    this.toAddresses = '';
                    this.isToDisabled = false;
                    this.showMemberSnapshot = true;
                }
                break;

            case 'Both':
                let to = [];
                let cc = [];

                if (this.customerEmail) {
                    to.push(this.customerEmail);
                }

                if (this.memberSnapshot.primaryEmail) {
                    cc.push(this.memberSnapshot.primaryEmail);
                    if (this.memberSnapshot.additionalEmails && this.memberSnapshot.additionalEmails.length) {
                        cc.push(...this.memberSnapshot.additionalEmails);
                    }
                }

                this.toAddresses = to.join('; ');
                this.ccAddresses = cc.join('; ');
                this.isToDisabled = true;
                this.isCcDisabled = true;
                this.showCcField = true;
                this.showMemberSnapshot = true;

                if (!this.customerEmail && !this.memberSnapshot.primaryEmail) {
                    this.validationError = 'No email addresses found for customer or member.';
                } else if (!this.customerEmail) {
                    this.validationError = 'Warning: No customer email found. Only member emails will be added.';
                } else if (!this.memberSnapshot.primaryEmail) {
                    this.validationError = 'Warning: No member email found. Only customer email will be added.';
                }
                break;

            case 'Other':
                this.toAddresses = '';
                this.ccAddresses = '';
                this.isToDisabled = false;
                this.isCcDisabled = false;
                this.showCcField = false;
                this.showMemberSnapshot = false;
                this.validationError = 'No auto-population applied. Enter recipient email manually.';
                break;

            default:
                break;
        }
    }

    handleToChange(event) {
        if (!this.isToDisabled) {
            this.toAddresses = event.detail.value;
        }
    }

    handleCcChange(event) {
        if (!this.isCcDisabled) {
            this.ccAddresses = event.detail.value;
        }
    }

    refreshMemberData() {
        this.loadMemberData();
    }

    async handleTemplateChange(event) {
        this.selectedTemplateId = event.detail.value;
        if (this.selectedTemplateId) {
            this.isLoading = true;
            try {
                const templateContent = await getTemplateContent({
                    templateId: this.selectedTemplateId,
                    caseId: this.caseId
                });
                if (templateContent) {
                    this.templatePreview = templateContent.body || '';
                    this.emailSubject = templateContent.subject || this.emailSubject;
                    this.emailBody = this.replaceDynamicFields(this.templatePreview);
                }
            } catch (error) {
                this.validationError = 'Error loading template: ' + (error.body?.message || error.message);
            } finally {
                this.isLoading = false;
            }
        } else {
            this.templatePreview = '';
        }
    }

    replaceDynamicFields(text) {
        if (!text) return '';

        const replacements = {
            '{{Customer_Name}}': this.customerName || 'Valued Customer',
            '{{Ticket_ID}}': this.caseNumber || '',
            '{{Customer_Mobile}}': this.customerMobile || 'N/A',
            '{{Case_Subject}}': this.caseSubject || '',
            '{{Member_Name}}': (this.memberSnapshot && this.memberSnapshot.name) ? this.memberSnapshot.name : 'N/A'
        };

        let result = text;
        for (const [key, value] of Object.entries(replacements)) {
            result = result.replace(new RegExp(key, 'g'), value);
        }
        return result;
    }

    applyTemplateToBody() {
        let body = this.templatePreview || '';
        body = this.replaceDynamicFields(body);
        this.emailBody = body;
    }

    insertDynamicField(event) {
        const field = event.detail.value;
        if (field) {
            this.emailBody = this.emailBody + ' ' + field;
            this.emailBody = this.replaceDynamicFields(this.emailBody);
            setTimeout(() => {
                event.target.value = '';
            }, 1000);
        }
    }

    applyBold() {
        const textarea = this.template.querySelector('lightning-textarea');
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const selected = this.emailBody.substring(start, end);
        if (selected) {
            this.emailBody = this.emailBody.substring(0, start) + '<strong>' + selected + '</strong>' + this.emailBody.substring(end);
        } else {
            this.emailBody = this.emailBody + '<strong>bold text</strong>';
        }
    }

    applyItalic() {
        const textarea = this.template.querySelector('lightning-textarea');
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const selected = this.emailBody.substring(start, end);
        if (selected) {
            this.emailBody = this.emailBody.substring(0, start) + '<em>' + selected + '</em>' + this.emailBody.substring(end);
        } else {
            this.emailBody = this.emailBody + '<em>italic text</em>';
        }
    }

    insertLink() {
        const url = prompt('Enter URL:');
        if (url) {
            const linkText = prompt('Enter link text:') || url;
            this.emailBody = this.emailBody + '<a href="' + url + '">' + linkText + '</a>';
        }
    }

    handleBodyChange(event) {
        this.emailBody = event.detail.value;
    }

    handleSubjectChange(event) {
        this.emailSubject = event.detail.value;
    }

    handleFileUpload(event) {
        const uploadedFiles = event.detail.files;

        if (uploadedFiles && uploadedFiles.length > 0) {
            uploadedFiles.forEach(file => {
                this.attachments = [...this.attachments, {
                    id: file.contentVersionId,
                    name: file.name,
                    size: 0,
                    contentVersionId: file.contentVersionId,
                    password: '',
                    isPasswordProtected: false
                }];
            });
        }
    }

    handlePasswordChange(event) {
        const attachmentId = event.target.dataset.id;
        const password = event.detail.value;

        this.attachments = this.attachments.map(attachment => {
            if (attachment.id === attachmentId) {
                return {
                    ...attachment,
                    password: password,
                    isPasswordProtected: password ? true : false
                };
            }
            return attachment;
        });
    }

    removeAttachment(event) {
        const attachmentId = event.target.dataset.id;
        this.attachments = this.attachments.filter(attachment => attachment.id !== attachmentId);
    }

    handlePreview() {
        this.previewTo = this.toAddresses || '(Not set)';
        this.previewCc = this.ccAddresses || '';
        this.previewSubject = this.replaceDynamicFields(this.emailSubject) || '[No Subject]';
        this.previewBody = this.replaceDynamicFields(this.emailBody) || '[No body content]';
        this.previewAttachments = this.attachments.map(att => ({
            id: att.id,
            name: att.name,
            password: att.password || ''
        }));
        this.showPreviewModal = true;
    }

    closePreview() {
        this.showPreviewModal = false;
        this.previewBody = '';
    }

    async handleSend() {
        if (!this.toAddresses && this.recipientType !== 'Other') {
            this.validationError = 'Please add at least one recipient.';
            return;
        }

        if (!this.emailBody.trim()) {
            this.validationError = 'Email body cannot be empty.';
            return;
        }

        this.isLoading = true;
        this.validationError = '';

        try {
            const attachmentsWithContent = [];
            for (const attachment of this.attachments) {
                attachmentsWithContent.push({
                    //name: attachment.name,
                    contentVersionId: attachment.contentVersionId,
                    isPasswordProtected: attachment.isPasswordProtected,
                    password: attachment.password || ''
                });
            }

            const emailData = {
                caseId: this.caseId,
                toAddresses: this.toAddresses,
                ccAddresses: this.ccAddresses,
                subject: this.replaceDynamicFields(this.emailSubject),
                body: this.replaceDynamicFields(this.emailBody),
                attachments: attachmentsWithContent,
                recipientType: this.recipientType
            };
            //console.log('emailData:', JSON.stringify(emailData));
            //console.log('Sending email with data:', emailData);
            const result = await sendEmail({
                caseId: this.caseId,
                toAddresses: this.toAddresses,
                ccAddresses: this.ccAddresses,
                subject: this.replaceDynamicFields(this.emailSubject),
                body: this.replaceDynamicFields(this.emailBody),
                recipientType: this.recipientType,
                attachmentsJson: JSON.stringify(attachmentsWithContent)
            });

            //const result = await sendEmail({ request: emailData })

            //Check for result object existence and success === true
            if (result && result.success === true) {
                this.showToast('Success', 'Email sent successfully', 'success');
                setTimeout(() => {
                    this.handleCancel();
                }, 1000);
            } else {
                //Handle null/undefined result or failed result
                const errorMessage = (result && result.message) ? result.message : 'Failed to send email. Please try again.';
                this.validationError = errorMessage;
                this.showToast('Error', errorMessage, 'error');
            }
        } catch (error) {
            //Always show error toast on exception
            const errorMessage = 'Error sending email: ' + (error.body?.message || error.message);
            this.validationError = errorMessage;
            this.showToast('Error', errorMessage, 'error');
        } finally {
            this.isLoading = false;
        }
    }

    showToast(title, message, variant) {
        const event = new ShowToastEvent({
            title: title,
            message: message,
            variant: variant
        });
        this.dispatchEvent(event);
    }

    handleCancel() {
        const closeEvent = new CustomEvent('close');
        this.dispatchEvent(closeEvent);
    }
}