package com.qlvmb.airticket.repository;

import com.qlvmb.airticket.domain.entity.SupportMessageEntity;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SupportMessageRepository extends JpaRepository<SupportMessageEntity, Long> {

  interface UnreadCount {
    Long getConversationId();

    long getTotal();
  }

  Optional<SupportMessageEntity> findByConversationIdAndClientMessageId(Long conversationId, UUID clientMessageId);

  @EntityGraph(attributePaths = "sender")
  List<SupportMessageEntity> findTop100ByConversationIdAndIdGreaterThanOrderById(Long conversationId, Long afterId);

  long countByConversationIdAndSenderTypeNotAndIdGreaterThan(Long conversationId, String senderType, Long afterId);

  @Query("select coalesce(max(m.id), 0) from SupportMessageEntity m where m.conversationId = :conversationId")
  long findLastId(@Param("conversationId") Long conversationId);

  @Query("""
      select m from SupportMessageEntity m where m.id in (
        select max(latest.id) from SupportMessageEntity latest
        where latest.conversationId in :conversationIds group by latest.conversationId)
      """)
  List<SupportMessageEntity> findLatestByConversationIds(@Param("conversationIds") Collection<Long> conversationIds);

  @Query("""
      select m.conversationId as conversationId, count(m) as total
      from SupportMessageEntity m
      join SupportConversationEntity c on c.id = m.conversationId
      where c.id in :conversationIds and m.senderType = 'CUSTOMER' and m.id > c.staffLastReadId
      group by m.conversationId
      """)
  List<UnreadCount> countUnreadForStaff(@Param("conversationIds") Collection<Long> conversationIds);
}
