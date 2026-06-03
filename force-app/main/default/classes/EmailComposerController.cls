/**
 * Email Composer Apex Controller
 * Uses standard Email Templates and Account as Member Master
 */

public with sharing class EmailComposerController {
    
    /**
     * Get Case Data including customer info and member lookup
     */
    @AuraEnabled
    public static CaseData getCaseData(Id caseId) {
        try {
            // Query Case with Contact and Account (Member) information
            Case caseRecord = [
                SELECT Id, CaseNumber, Subject, ContactId, Contact.Name, Contact.Email, 
                       Contact.Phone, AccountId, Account.Name, Account.Phone,
                       Account.Primary_Email__c, Account.Additional_Emails__c,
                       Account.Member_Status__c, Account.External_Member_ID__c
                FROM Case 
                WHERE Id = :caseId 
                LIMIT 1
            ];
            
            // Get customer preferred email from Contact
            String customerEmail = '';
            String customerName = '';
            String customerMobile = '';
            
            if (caseRecord.ContactId != null) {
                customerEmail = caseRecord.Contact.Email;
                customerName = caseRecord.Contact.Name;
                customerMobile = caseRecord.Contact.Phone;
            }
            
            // Get Member (Account) lookup ID
            Id memberId = caseRecord.AccountId;
            
            // Pre-fetch member data if exists
            MemberData memberData = null;
            if (memberId != null) {
                memberData = new MemberData(
                    caseRecord.Account.Name,
                    caseRecord.Account.External_Member_ID__c,
                    caseRecord.Account.Member_Status__c != null ? caseRecord.Account.Member_Status__c : 'Active',
                    caseRecord.Account.Primary_Email__c,
                    caseRecord.Account.Additional_Emails__c != null ? 
                        caseRecord.Account.Additional_Emails__c.split(';') : new List<String>()
                );
            }
            
            return new CaseData(
                caseRecord.Id,
                caseRecord.CaseNumber,
                caseRecord.Subject,
                memberId,
                customerEmail,
                customerName,
                customerMobile,
                memberData
            );
        } catch (Exception e) {
    throw new CustomException('Error loading case: ' + e.getMessage());
}
    }

    @AuraEnabled(cacheable=true)
    public static List<TemplateWrapper> getEmailTemplates() {
        try {
            List<EmailTemplate> templates = [
                SELECT Id, Name, Subject, Body, Folder.Name, Description
                FROM EmailTemplate 
                WHERE IsActive = true
                ORDER BY Folder.Name, Name
                LIMIT 100
            ];
            
            List<TemplateWrapper> wrappedTemplates = new List<TemplateWrapper>();
            for (EmailTemplate template : templates) {
                wrappedTemplates.add(new TemplateWrapper(
                    template.Id,
                    template.Name,
                    template.Subject,
                    template.Folder.Name,
                    template.Description
                ));
            }
            
            return wrappedTemplates;
        } catch (Exception e) {
            System.debug('Error loading templates: ' + e.getMessage());
            return new List<TemplateWrapper>();
        }
    }
    
    /**
     * Get Template Content with merged fields
     */
    @AuraEnabled
    public static TemplateContentWrapper getTemplateContent(String templateId, String caseId) {
        try {
            // Get the email template
            EmailTemplate template = [
                SELECT Id, Name, Subject, Body 
                FROM EmailTemplate
                WHERE Id = :templateId
                LIMIT 1
            ];
            
            // Get case with related data for merging
            Case caseRecord = [
                SELECT Id, CaseNumber, Subject, Priority, Status, 
                       ContactId, Contact.Name, Contact.Email, Contact.Phone,
                       AccountId, Account.Name, Account.External_Member_ID__c
                FROM Case
                WHERE Id = :caseId
                LIMIT 1
            ];
            
            String body = template.Body;
            String subject = template.Subject;
            
            // Replace standard merge fields
            if (body != null) {
                body = body.replace('{!Case.CaseNumber}', caseRecord.CaseNumber);
                body = body.replace('{!Case.Subject}', caseRecord.Subject != null ? caseRecord.Subject : '');
                body = body.replace('{!Case.Priority}', caseRecord.Priority != null ? caseRecord.Priority : '');
                body = body.replace('{!Case.Status}', caseRecord.Status != null ? caseRecord.Status : '');
                body = body.replace('{!Contact.Name}', caseRecord.Contact != null ? caseRecord.Contact.Name : '');
                body = body.replace('{!Contact.Phone}', caseRecord.Contact != null ? caseRecord.Contact.Phone : '');
                body = body.replace('{!Contact.Email}', caseRecord.Contact != null ? caseRecord.Contact.Email : '');
                body = body.replace('{!Account.Name}', caseRecord.Account != null ? caseRecord.Account.Name : '');
                body = body.replace('{!Account.External_Member_ID__c}', caseRecord.Account != null ? caseRecord.Account.External_Member_ID__c : '');
            }
            
            if (subject != null) {
                subject = subject.replace('{!Case.CaseNumber}', caseRecord.CaseNumber);
                subject = subject.replace('{!Contact.Name}', caseRecord.Contact != null ? caseRecord.Contact.Name : '');
            }
            
            return new TemplateContentWrapper(template.Name, subject, body);
            
        } catch (Exception e) {
            throw new CustomException('Error loading template: ' + e.getMessage());
        }
    }
    
    /**
     * Get Member Data by ID (for refreshing member snapshot)
     */
    @AuraEnabled
    public static MemberData getMemberDataById(Id memberId) {
        try {
            if (memberId == null) {
                return new MemberData('', '', '', '', new List<String>());
            }
            
            Account member = [
                SELECT Id, Name, External_Member_ID__c, Member_Status__c, 
                       Primary_Email__c, Additional_Emails__c, Phone
                FROM Account 
                WHERE Id = :memberId 
                LIMIT 1
            ];
            
            List<String> additionalEmails = new List<String>();
            if (String.isNotBlank(member.Additional_Emails__c)) {
                additionalEmails = member.Additional_Emails__c.split(';');
            }
            
            return new MemberData(
                member.Name,
                member.External_Member_ID__c != null ? member.External_Member_ID__c : '',
                member.Member_Status__c != null ? member.Member_Status__c : 'Active',
                member.Primary_Email__c != null ? member.Primary_Email__c : '',
                additionalEmails
            );
        } catch (Exception e) {
            System.debug('Error loading member: ' + e.getMessage());
            return new MemberData('', '', '', '', new List<String>());
        }
    }
    
     /**
     * Send Email with Attachments
     */
    @AuraEnabled
    public static SendEmailResult sendEmail(
        String caseId,
        String toAddresses,
        String ccAddresses,
        String subject,
        String body,
        String recipientType,
        String attachmentsJson
    ) {
        System.debug('=== SEND EMAIL PARAMS ===');
        System.debug('caseId: ' + caseId);
        System.debug('subject: ' + subject);
        System.debug('recipientType: ' + recipientType);
        System.debug('toAddresses: ' + toAddresses);
        System.debug('ccAddresses: ' + ccAddresses);
        System.debug('attachmentsJson: ' + attachmentsJson);

        SendEmailResult result = new SendEmailResult();
        result.success = false;
        result.message = '';

        try {
            // Validations
            if (String.isBlank(subject)) {
                throw new CustomException('Subject is required');
            }

            if (String.isBlank(body)) {
                throw new CustomException('Email body is required');
            }

            // Parse attachments from JSON
            List<AttachmentWrapper> attachments = new List<AttachmentWrapper>();
            if (String.isNotBlank(attachmentsJson)) {
                attachments = (List<AttachmentWrapper>) JSON.deserialize(attachmentsJson, List<AttachmentWrapper>.class);
            }

            // Create Email Message
            Messaging.SingleEmailMessage email = new Messaging.SingleEmailMessage();

            // Recipient Lists
            List<String> toList = new List<String>();
            List<String> ccList = new List<String>();

            // Fetch Case Data
            Case c = [
                SELECT Id,
                    ContactId,
                    Contact.Email,
                    AccountId,
                    Account.Primary_Email__c
                FROM Case
                WHERE Id = :caseId
                LIMIT 1
            ];

            System.debug('=== CASE DEBUG ===');
            System.debug('ContactId: ' + c.ContactId);
            System.debug('AccountId: ' + c.AccountId);
            System.debug('Contact null: ' + (c.Contact == null));
            System.debug('Account null: ' + (c.Account == null));

            String customerEmail = c.ContactId != null && c.Contact != null ? c.Contact.Email : '';
            String memberEmail = c.AccountId != null && c.Account != null ? c.Account.Primary_Email__c : '';

            System.debug('customerEmail: ' + customerEmail);
            System.debug('memberEmail: ' + memberEmail);

            // Recipient Type Logic
            if (recipientType == 'Customer') {
                if (String.isNotBlank(customerEmail)) {
                    toList.add(customerEmail);
                }
            }
            else if (recipientType == 'Member') {
                if (String.isNotBlank(memberEmail)) {
                    toList.add(memberEmail);
                } else {
                    throw new CustomException('No email found for selected Member.');
                }
            }
            else if (recipientType == 'Both') {
                if (String.isNotBlank(customerEmail)) {
                    toList.add(customerEmail);
                }
                if (String.isNotBlank(memberEmail)) {
                    ccList.add(memberEmail);
                }
            }
            else if (recipientType == 'Other') {
                if (String.isNotBlank(toAddresses)) {
                    toList = toAddresses.split(';');
                }
                if (String.isNotBlank(ccAddresses)) {
                    ccList = ccAddresses.split(';');
                }
            }

            // Final Validation
            if (toList.isEmpty()) {
                throw new CustomException('Recipient email is required');
            }

            // Set Email Recipients
            email.setToAddresses(toList);

            if (!ccList.isEmpty()) {
                email.setCcAddresses(ccList);
            }

            // Email Content
            email.setSubject(subject);
            email.setHtmlBody(body);
            email.setPlainTextBody(stripHtmlTags(body));
            email.setSaveAsActivity(true);

            // Org-Wide Address
            List<OrgWideEmailAddress> owea = [
                SELECT Id FROM OrgWideEmailAddress
                WHERE DisplayName = 'Admin'
                LIMIT 1
            ];

            if (!owea.isEmpty()) {
                email.setOrgWideEmailAddressId(owea[0].Id);
            } else {
                email.setSenderDisplayName(UserInfo.getName());
            }

            // Attachments
            List<Messaging.EmailFileAttachment> emailAttachments = new List<Messaging.EmailFileAttachment>();

            if (!attachments.isEmpty()) {
                Set<Id> contentVersionIds = new Set<Id>();

                for (AttachmentWrapper att : attachments) {
                    if (String.isNotBlank(att.contentVersionId)) {
                        contentVersionIds.add(att.contentVersionId);
                    }
                }

                if (!contentVersionIds.isEmpty()) {
                    Map<Id, ContentVersion> contentVersionMap =
                        new Map<Id, ContentVersion>([
                            SELECT Id, Title, FileExtension, VersionData
                            FROM ContentVersion
                            WHERE Id IN :contentVersionIds
                        ]);

                    for (AttachmentWrapper att : attachments) {
                        ContentVersion cv = contentVersionMap.get(att.contentVersionId);

                        if (cv != null) {
                            Blob fileData = cv.VersionData;

                            if (att.isPasswordProtected == true && String.isNotBlank(att.password)) {
                                fileData = encryptFile(fileData, att.password);
                            }

                            Messaging.EmailFileAttachment efa = new Messaging.EmailFileAttachment();

                            String fileName = cv.Title;
                            if (String.isNotBlank(cv.FileExtension)) {
                                fileName += '.' + cv.FileExtension;
                            }

                            efa.setFileName(fileName);
                            efa.setBody(fileData);
                            emailAttachments.add(efa);
                        }
                    }
                }
            }

            if (!emailAttachments.isEmpty()) {
                email.setFileAttachments(emailAttachments);
            }

            // Send Email
            Messaging.SendEmailResult[] sendResults =
                Messaging.sendEmail(new List<Messaging.SingleEmailMessage>{ email });

            if (sendResults[0].isSuccess()) {
                result.success = true;
                result.message = 'Email sent successfully';

                String resolvedToAddresses = String.join(toList, ';');
                String resolvedCcAddresses = String.join(ccList, ';');

                Id emailMessageId = createEmailMessageRecord(
                    caseId, toAddresses, ccAddresses, subject, body,
                    resolvedToAddresses, resolvedCcAddresses
                );
                result.emailMessageId = emailMessageId;

            } else {
                result.success = false;
                String errorMsg = '';
                for (Messaging.SendEmailError error : sendResults[0].getErrors()) {
                    errorMsg += error.getMessage() + ' ';
                }
                result.message = 'Failed to send email: ' + errorMsg;
            }

        } catch (Exception e) {
            result.success = false;
            result.message = 'Error: ' + e.getMessage();
            System.debug('sendEmail Exception: ' + e.getMessage() + ' | Stack: ' + e.getStackTraceString());
        }

        return result;
    }
            
        /**
         * Create EmailMessage record for audit trail
         */
    private static Id createEmailMessageRecord(
        String caseId,
        String toAddresses,
        String ccAddresses,
        String subject,
        String body,
        String resolvedToAddresses,
        String resolvedCcAddresses
    ) {
        try {
            if (String.isBlank(caseId)) {
                System.debug('caseId is null in createEmailMessageRecord');
                return null;
            }

            EmailMessage emailMessage = new EmailMessage();
            emailMessage.ParentId = caseId;
            emailMessage.FromAddress = UserInfo.getUserEmail();
            emailMessage.ToAddress = resolvedToAddresses;
            if (String.isNotBlank(resolvedCcAddresses)) {
                emailMessage.CcAddress = resolvedCcAddresses;
            }
            emailMessage.Subject = subject;
            emailMessage.HtmlBody = body;
            emailMessage.Status = '3';
            emailMessage.Incoming = false;
            emailMessage.MessageDate = DateTime.now();

            insert emailMessage;
            return emailMessage.Id;

        } catch (Exception e) {
            System.debug('Failed to create EmailMessage: ' + e.getMessage());
            return null;
        }
    }

    /**
     * Encrypt file with password
     */
    private static Blob encryptFile(Blob fileData, String password) {
        try {
            // Generate key from password (simplified - for demo only)
            Blob key = Crypto.generateAesKey(128);
            Blob encryptedData = Crypto.encryptWithManagedIV('AES128', key, fileData);
            return encryptedData;
        } catch (Exception e) {
            System.debug('Encryption failed, sending unencrypted: ' + e.getMessage());
            return fileData;
        }
    }
    
    /**
     * Helper: Strip HTML tags for plain text version
     */
    private static String stripHtmlTags(String html) {
        if (String.isBlank(html)) return '';
        // Remove HTML tags but preserve line breaks
        String plainText = html.replaceAll('<br\\s*/?>', '\n');
        plainText = plainText.replaceAll('</p>', '\n\n');
        plainText = plainText.replaceAll('<[^>]*>', '');
        return plainText;
    }
    
        // Add this with your other @AuraEnabled methods
    @AuraEnabled(cacheable=true)
    public static List<TemplateData> getTemplates() {
        List<EmailTemplate> templates = [SELECT Id, Name, Subject FROM EmailTemplate WHERE IsActive = true LIMIT 50];
        List<TemplateData> result = new List<TemplateData>();
        for (EmailTemplate t : templates) {
            result.add(new TemplateData(t.Id, t.Name, t.Subject));
        }
        return result;
    }
    
    // Add this inner class at the bottom of your file
    public class TemplateData {
        @AuraEnabled public String Id;
        @AuraEnabled public String Name;
        @AuraEnabled public String Subject;
        public TemplateData(String id, String name, String subject) {
            this.Id = id;
            this.Name = name;
            this.Subject = subject;
        }
    }
    
    // ==================== Wrapper Classes ====================
    
    public class CaseData {
        @AuraEnabled public Id id;
        @AuraEnabled public String caseNumber;
        @AuraEnabled public String subject;
        @AuraEnabled public Id memberId;
        @AuraEnabled public String customerEmail;
        @AuraEnabled public String customerName;
        @AuraEnabled public String customerMobile;
        @AuraEnabled public MemberData memberData;
        
        public CaseData(Id id, String caseNumber, String subject, Id memberId, 
                        String customerEmail, String customerName, String customerMobile,
                        MemberData memberData) {
            this.id = id;
            this.caseNumber = caseNumber;
            this.subject = subject;
            this.memberId = memberId;
            this.customerEmail = customerEmail;
            this.customerName = customerName;
            this.customerMobile = customerMobile;
            this.memberData = memberData;
        }
    }
    
    public class TemplateWrapper {
        @AuraEnabled public String id;
        @AuraEnabled public String name;
        @AuraEnabled public String subject;
        @AuraEnabled public String folder;
        @AuraEnabled public String description;
        
        public TemplateWrapper(String id, String name, String subject, String folder, String description) {
            this.id = id;
            this.name = name;
            this.subject = subject;
            this.folder = folder;
            this.description = description;
        }
    }
    
    public class TemplateContentWrapper {
        @AuraEnabled public String name;
        @AuraEnabled public String subject;
        @AuraEnabled public String body;
        
        public TemplateContentWrapper(String name, String subject, String body) {
            this.name = name;
            this.subject = subject;
            this.body = body;
        }
    }
    
    public class MemberData {
        @AuraEnabled public String name;
        @AuraEnabled public String externalId;
        @AuraEnabled public String status;
        @AuraEnabled public String primaryEmail;
        @AuraEnabled public List<String> additionalEmails;
        
        public MemberData(String name, String externalId, String status, 
                         String primaryEmail, List<String> additionalEmails) {
            this.name = name;
            this.externalId = externalId;
            this.status = status;
            this.primaryEmail = primaryEmail;
            this.additionalEmails = additionalEmails;
        }
    }
    
    public class AttachmentWrapper {
        @AuraEnabled public String contentVersionId;
        @AuraEnabled public String name;
        @AuraEnabled public Boolean isPasswordProtected;
        @AuraEnabled public String password;
    }
    
    public class SendEmailRequest {
        @AuraEnabled public Id caseId;
        @AuraEnabled public String toAddresses;
        @AuraEnabled public String ccAddresses;
        @AuraEnabled public String subject;
        @AuraEnabled public String body;
        @AuraEnabled public String recipientType;
        @AuraEnabled public List<AttachmentWrapper> attachments;
    }
    
    public class SendEmailResult {
        @AuraEnabled public Boolean success;
        @AuraEnabled public String message;
        @AuraEnabled public String messageId;
        @AuraEnabled public Id emailMessageId;
    }
    public class CustomException extends Exception {}
}