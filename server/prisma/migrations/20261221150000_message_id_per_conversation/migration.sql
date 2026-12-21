-- Message ids are chosen by the client: scope them to the conversation so an id
-- in someone else's conversation can neither collide with nor be probed from yours.
ALTER TABLE "Message" DROP CONSTRAINT "Message_pkey";
ALTER TABLE "Message" ADD CONSTRAINT "Message_pkey" PRIMARY KEY ("conversationId", "id");
